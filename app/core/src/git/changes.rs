//! The working tree: what changed, and committing a selection of it.

use super::{
    diff,
    run::{blocking, change_in, git, read},
};
use std::path::Path;

#[derive(serde::Serialize, Debug, PartialEq, Default)]
pub struct Change {
    /// Relative to the repository's top folder.
    pub path: String,
    /// The previous path of a rename.
    pub old: Option<String>,
    /// `modified`, `added`, `deleted`, `renamed`, `untracked` or `conflict`.
    pub kind: &'static str,
    /// The index has some of this change.
    pub staged: bool,
    /// The file on disk has changes the index does not.
    pub unstaged: bool,
}

#[derive(serde::Serialize, Default)]
pub struct Overview {
    /// The repository's top folder.
    pub top: String,
    /// Empty when HEAD is detached.
    pub branch: String,
    /// Empty before the first commit.
    pub head: String,
    upstream: Option<String>,
    /// Address of the `origin` remote, if there is one.
    origin: Option<String>,
    ahead: u32,
    behind: u32,
    /// An unfinished `merge`, `rebase`, `cherry-pick` or `revert`.
    pub operation: Option<&'static str>,
    /// How far a stopped rebase got, such as `2 of 5`.
    progress: Option<String>,
    pub changes: Vec<Change>,
}

pub fn operation(root: &str) -> Option<&'static str> {
    let git_dir = git(root, &["rev-parse", "--git-dir"])?;
    let dir = Path::new(root).join(git_dir.trim_end());
    [
        ("rebase-merge", "rebase"),
        ("rebase-apply", "rebase"),
        ("MERGE_HEAD", "merge"),
        ("CHERRY_PICK_HEAD", "cherry-pick"),
        ("REVERT_HEAD", "revert"),
    ]
    .into_iter()
    .find_map(|(file, name)| dir.join(file).exists().then_some(name))
}

/// Parses `git status --porcelain=v2 --branch -z`.
pub fn parse(output: &str, overview: &mut Overview) {
    let mut records = output.split_terminator('\0');
    while let Some(record) = records.next() {
        let (tag, rest) = record.split_at(record.len().min(2));
        match tag {
            "# " => match rest.split_once(' ') {
                Some(("branch.oid", oid)) if oid != "(initial)" => overview.head = oid.into(),
                Some(("branch.head", head)) if head != "(detached)" => {
                    overview.branch = head.into()
                }
                Some(("branch.upstream", name)) => overview.upstream = Some(name.into()),
                Some(("branch.ab", counts)) => {
                    let mut counts = counts
                        .split(' ')
                        .filter_map(|n| n.get(1..).and_then(|n| n.parse().ok()));
                    overview.ahead = counts.next().unwrap_or(0);
                    overview.behind = counts.next().unwrap_or(0);
                }
                _ => {}
            },
            "? " => overview.changes.push(Change {
                path: rest.into(),
                old: None,
                kind: "untracked",
                unstaged: true,
                ..Default::default()
            }),
            "1 " | "2 " | "u " => {
                // The path is last and may hold spaces, so split off only the fields before it.
                let fields = match tag {
                    "1 " => 8,
                    "2 " => 9,
                    _ => 10,
                };
                let mut parts = rest.splitn(fields, ' ');
                let xy = parts.next().unwrap_or("..");
                let Some(path) = parts.last() else { continue };
                // A rename or copy is followed by the old path.
                let old = (tag == "2 ").then(|| records.next()).flatten();
                let copied = tag == "2 " && !xy.contains('R');
                let kind = match xy.as_bytes() {
                    _ if tag == "u " => "conflict",
                    [_, b'D'] | [b'D', _] => "deleted",
                    _ if tag == "2 " && !copied => "renamed",
                    [b'A', _] => "added",
                    _ if copied => "added",
                    _ => "modified",
                };
                overview.changes.push(Change {
                    path: path.into(),
                    old: old.filter(|_| kind == "renamed").map(Into::into),
                    kind,
                    staged: tag != "u " && !xy.starts_with('.'),
                    unstaged: !xy.ends_with('.'),
                });
            }
            _ => {}
        }
    }
}

fn progress(root: &str) -> Option<String> {
    let git_dir = git(root, &["rev-parse", "--git-dir"])?;
    let dir = Path::new(root)
        .join(git_dir.trim_end())
        .join("rebase-merge");
    let number = |file: &str| std::fs::read_to_string(dir.join(file)).ok();
    Some(format!(
        "{} of {}",
        number("msgnum")?.trim(),
        number("end")?.trim()
    ))
}

pub fn overview(root: &str) -> Option<Overview> {
    let top = git(root, &["rev-parse", "--show-toplevel"])?;
    let mut overview = Overview {
        top: top.trim_end().into(),
        operation: operation(root),
        progress: progress(root),
        ..Default::default()
    };
    let args = [
        "status",
        "--porcelain=v2",
        "--branch",
        "-z",
        "--untracked-files=all",
    ];
    parse(&git(root, &args)?, &mut overview);
    overview.origin = git(root, &["config", "--get", "remote.origin.url"])
        .map(|url| url.trim_end().to_owned())
        .filter(|url| !url.is_empty());
    // `.idea` stays out of sight, as everywhere in Brisa, unless the repository tracks it.
    overview
        .changes
        .retain(|c| c.kind != "untracked" || !c.path.split('/').any(|part| part == ".idea"));
    Some(overview)
}

/// `None` outside a git repository.
#[tauri::command]
pub async fn git_overview(root: String) -> Option<Overview> {
    super::run::blocking(move || Ok(overview(&root))).await.ok().flatten()
}

/// Some hunks of one file.
#[derive(serde::Deserialize)]
pub struct Part {
    pub path: String,
    pub hunks: Vec<String>,
}

/// Commits the files named, as they are on disk, plus the chosen hunks of the `parts`, and
/// leaves everything else alone. During a merge (or another unfinished operation) git commits
/// the whole index as well.
pub fn commit(
    root: &str,
    paths: &[String],
    parts: &[Part],
    message: &str,
    amend: bool,
) -> Result<(), String> {
    if message.trim().is_empty() {
        return Err("Write a commit message".into());
    }
    let found = overview(root).ok_or("Not a git repository")?;
    if found.changes.iter().any(|c| c.kind == "conflict") {
        return Err("Resolve the conflicts first".into());
    }
    // Paths are relative to the top folder, and taken literally (no wildcards).
    let top = found.top.as_str();
    let mut wanted: Vec<&str> = Vec::new();
    let mut add: Vec<&str> = Vec::new();
    let mut there = 0;
    for change in found.changes.iter().filter(|c| paths.contains(&c.path)) {
        there += 1;
        wanted.push(&change.path);
        wanted.extend(change.old.as_deref());
        // A file deleted from the index has nothing to add.
        if Path::new(top).join(&change.path).symlink_metadata().is_ok() {
            add.push(&change.path);
        }
    }
    // Not by `wanted`, where a renamed file has two paths.
    if there < paths.len() {
        return Err("The changes moved on. Check the selection and commit again.".into());
    }
    let mut args = vec!["commit", "--file=-"];
    if amend {
        args.push("--amend");
    }
    if !parts.is_empty() {
        return commit_parts(&found, &wanted, parts, &args, message);
    }
    if !add.is_empty() {
        run(top, &["add"], &add, None, None)?;
    }
    if found.operation.is_none() {
        if wanted.is_empty() && !amend {
            return Err("Select the files to commit".into());
        }
        args.push("--only");
    } else {
        wanted.clear();
    }
    run(top, &args, &wanted, Some(message.as_bytes()), None)
}

fn find(root: &str, path: &str) -> Result<(Overview, usize), String> {
    let found = overview(root).ok_or("Not a git repository")?;
    let at = found.changes.iter().position(|c| c.path == path);
    let at = at.ok_or_else(|| format!("{path} has no changes any more"))?;
    Ok((found, at))
}

/// Adds one file's changes to the index, or takes them out of it. The file is not touched.
pub fn stage(root: &str, path: &str, on: bool) -> Result<(), String> {
    let (found, at) = find(root, path)?;
    let change = &found.changes[at];
    let mut paths = vec![change.path.as_str()];
    let args: &[&str] = if on {
        &["add", "--all"]
    } else {
        paths.extend(change.old.as_deref());
        // Before the first commit there is nothing to reset to.
        if found.head.is_empty() {
            &["rm", "--cached", "--force", "--quiet"]
        } else {
            &["reset", "--quiet", "HEAD"]
        }
    };
    run(&found.top, args, &paths, None, None)
}

/// Throws away one file's changes, staged or not, as of the last commit. A new file is deleted.
pub fn restore(root: &str, path: &str) -> Result<(), String> {
    let (found, at) = find(root, path)?;
    let change = &found.changes[at];
    if matches!(change.kind, "untracked" | "conflict") {
        return Err(format!("{path} cannot be restored"));
    }
    let mut paths = vec![change.path.as_str()];
    paths.extend(change.old.as_deref());
    let args: &[&str] = if found.head.is_empty() {
        &["rm", "--force", "--quiet"]
    } else {
        &["restore", "--source=HEAD", "--staged", "--worktree"]
    };
    run(&found.top, args, &paths, None, None)
}

#[tauri::command]
pub async fn git_stage(root: String, path: String, on: bool) -> Result<(), String> {
    blocking(move || stage(&root, &path, on)).await
}

#[tauri::command]
pub async fn git_restore(root: String, path: String) -> Result<(), String> {
    blocking(move || restore(&root, &path)).await
}

/// A git command followed by `--` and paths, which are never read as wildcards.
fn run(
    top: &str,
    args: &[&str],
    paths: &[&str],
    input: Option<&[u8]>,
    index: Option<&Path>,
) -> Result<(), String> {
    let mut all = vec!["--literal-pathspecs"];
    all.extend(args);
    all.push("--");
    all.extend(paths);
    change_in(top, &all, input, index).map(|_| ())
}

/// A commit built in a scratch index: the last commit, plus the whole files, plus the chosen
/// hunks. The working tree is never touched.
fn commit_parts(
    found: &Overview,
    whole: &[&str],
    parts: &[Part],
    args: &[&str],
    message: &str,
) -> Result<(), String> {
    let top = found.top.as_str();
    if found.operation.is_some() || found.head.is_empty() {
        return Err("Commit whole files here".into());
    }

    // Build every patch before changing anything.
    let mut patches = Vec::new();
    for part in parts {
        let moved = || {
            format!(
                "{} changed since you chose its parts. Click it to review.",
                part.path
            )
        };
        let change = found
            .changes
            .iter()
            .find(|c| c.path == part.path && c.kind == "modified")
            .ok_or_else(moved)?;
        let bytes = diff::working(top, change)?;
        let split = diff::split(&bytes);
        let mut patch = split.header.to_vec();
        let mut count = 0;
        for (key, hunk) in &split.hunks {
            if part.hunks.contains(key) {
                patch.extend_from_slice(hunk);
                count += 1;
            }
        }
        if count == 0 || count != part.hunks.len() {
            return Err(moved());
        }
        patches.push(patch);
    }

    let git_dir = read(top, &["rev-parse", "--git-dir"])?;
    let index = Path::new(top)
        .join(git_dir.trim_end())
        .join("brisa-commit-index");
    let result = (|| {
        change_in(top, &["read-tree", "HEAD"], None, Some(&index))?;
        if !whole.is_empty() {
            // `--all` records deletions; a path that is nowhere any more is skipped.
            let present: Vec<&str> = whole
                .iter()
                .copied()
                .filter(|p| {
                    Path::new(top).join(p).symlink_metadata().is_ok()
                        || git(top, &["cat-file", "-e", &format!("HEAD:{p}")]).is_some()
                })
                .collect();
            run(
                top,
                &["add", "--all", "--force"],
                &present,
                None,
                Some(&index),
            )?;
        }
        for patch in &patches {
            let apply = ["apply", "--cached", "--whitespace=nowarn", "-"];
            change_in(top, &apply, Some(patch), Some(&index))?;
        }
        change_in(top, args, Some(message.as_bytes()), Some(&index))
    })();
    let _ = std::fs::remove_file(&index);
    result?;

    // Point the real index at what was just committed; the files on disk keep the rest.
    let mut paths = whole.to_vec();
    paths.extend(parts.iter().map(|p| p.path.as_str()));
    run(top, &["reset", "--quiet", "HEAD"], &paths, None, None)
}

#[tauri::command]
pub async fn git_commit(
    root: String,
    paths: Vec<String>,
    parts: Vec<Part>,
    message: String,
    amend: bool,
) -> Result<(), String> {
    blocking(move || commit(&root, &paths, &parts, &message, amend)).await
}

#[derive(serde::Serialize)]
pub struct Last {
    message: String,
    /// Some remote branch already has this commit, so rewriting it needs a force push.
    pushed: bool,
}

/// The last commit, for Amend.
#[tauri::command]
pub async fn git_last_commit(root: String) -> Result<Last, String> {
    let message = read(&root, &["log", "-1", "--format=%B"])?;
    let remotes = read(&root, &["branch", "-r", "--contains", "HEAD"])?;
    Ok(Last {
        message: message.trim_end().into(),
        pushed: !remotes.trim().is_empty(),
    })
}
