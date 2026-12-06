//! The working tree: what changed, and committing a selection of it.

use super::run::{blocking, change, git, read};
use std::path::Path;

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Change {
    /// Relative to the repository's top folder.
    pub path: String,
    /// The previous path of a rename.
    pub old: Option<String>,
    /// `modified`, `added`, `deleted`, `renamed`, `untracked` or `conflict`.
    pub kind: &'static str,
}

#[derive(serde::Serialize, Default)]
pub struct Overview {
    /// The repository's top folder.
    top: String,
    /// Empty when HEAD is detached.
    pub branch: String,
    /// Empty before the first commit.
    pub head: String,
    upstream: Option<String>,
    ahead: u32,
    behind: u32,
    /// An unfinished `merge`, `rebase`, `cherry-pick` or `revert`.
    pub operation: Option<&'static str>,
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
                });
            }
            _ => {}
        }
    }
}

pub fn overview(root: &str) -> Option<Overview> {
    let top = git(root, &["rev-parse", "--show-toplevel"])?;
    let mut overview = Overview {
        top: top.trim_end().into(),
        operation: operation(root),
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
    // `.idea` stays out of sight, as everywhere in Brisa, unless the repository tracks it.
    overview
        .changes
        .retain(|c| c.kind != "untracked" || !c.path.split('/').any(|part| part == ".idea"));
    Some(overview)
}

/// `None` outside a git repository.
#[tauri::command]
pub async fn git_overview(root: String) -> Option<Overview> {
    overview(&root)
}

/// Commits the files named, as they are on disk, and leaves everything else alone. During a
/// merge (or another unfinished operation) git commits the whole index as well.
pub fn commit(root: &str, paths: &[String], message: &str, amend: bool) -> Result<(), String> {
    if message.trim().is_empty() {
        return Err("Write a commit message".into());
    }
    let found = overview(root).ok_or("Not a git repository")?;
    if found.changes.iter().any(|c| c.kind == "conflict") {
        return Err("Resolve the conflicts first".into());
    }
    // Paths are relative to the top folder, and taken literally (no wildcards).
    let top = found.top.as_str();
    let run = |args: &[&str], paths: &[&str], input: Option<&str>| {
        let mut all = vec!["--literal-pathspecs"];
        all.extend(args);
        all.push("--");
        all.extend(paths);
        change(top, &all, input)
    };
    let mut wanted: Vec<&str> = Vec::new();
    let mut add: Vec<&str> = Vec::new();
    for change in found.changes.iter().filter(|c| paths.contains(&c.path)) {
        wanted.push(&change.path);
        wanted.extend(change.old.as_deref());
        // A file deleted from the index has nothing to add.
        if Path::new(top).join(&change.path).symlink_metadata().is_ok() {
            add.push(&change.path);
        }
    }
    if wanted.len() < paths.len() {
        return Err("The changes moved on. Check the selection and commit again.".into());
    }
    if !add.is_empty() {
        run(&["add"], &add, None)?;
    }

    let mut args = vec!["commit", "--file=-"];
    if amend {
        args.push("--amend");
    }
    if found.operation.is_none() {
        if wanted.is_empty() && !amend {
            return Err("Select the files to commit".into());
        }
        args.push("--only");
    } else {
        wanted.clear();
    }
    run(&args, &wanted, Some(message)).map(|_| ())
}

#[tauri::command]
pub async fn git_commit(
    root: String,
    paths: Vec<String>,
    message: String,
    amend: bool,
) -> Result<(), String> {
    blocking(move || commit(&root, &paths, &message, amend)).await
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
