//! Local and remote branches: list, create, switch, rename and delete.

use super::run::{blocking, change, git, name, read, write};

#[derive(serde::Serialize, Debug)]
pub struct Ref {
    /// Full name: `refs/heads/…` or `refs/remotes/<remote>/…`.
    pub full: String,
    /// The remote of a remote branch.
    pub remote: Option<String>,
    /// Without the `refs/heads/` or `refs/remotes/<remote>/` part.
    pub name: String,
    upstream: String,
    /// Such as `ahead 1, behind 2` or `gone`.
    track: String,
    current: bool,
    /// Another worktree that has this branch checked out.
    worktree: Option<String>,
}

pub fn list(root: &str) -> Result<Vec<Ref>, String> {
    let remotes = read(root, &["remote"])?;
    // Remote names may hold slashes, so match them whole, longest first.
    let mut remotes: Vec<&str> = remotes.lines().collect();
    remotes.sort_by_key(|r| std::cmp::Reverse(r.len()));
    let top = git(root, &["rev-parse", "--show-toplevel"]).unwrap_or_default();
    let output = read(
        root,
        &[
            "for-each-ref",
            "--format=%(refname)%00%(upstream:short)%00%(upstream:track,nobracket)%00%(HEAD)%00%(worktreepath)",
            "refs/heads",
            "refs/remotes",
        ],
    )?;
    Ok(output
        .lines()
        .filter_map(|line| {
            let f: Vec<&str> = line.split('\0').collect();
            let [full, upstream, track, head, worktree] = f[..] else {
                return None;
            };
            let (remote, short) = match full.strip_prefix("refs/heads/") {
                Some(short) => (None, short),
                None => {
                    let rest = full.strip_prefix("refs/remotes/")?;
                    let (remote, short) = remotes
                        .iter()
                        .find_map(|r| Some((*r, rest.strip_prefix(r)?.strip_prefix('/')?)))?;
                    (Some(remote.to_owned()), short)
                }
            };
            if remote.is_some() && short == "HEAD" {
                return None;
            }
            let current = head == "*";
            Some(Ref {
                full: full.into(),
                remote,
                name: short.into(),
                upstream: upstream.into(),
                track: track.into(),
                current,
                worktree: (!current && !worktree.is_empty() && worktree != top.trim_end())
                    .then(|| worktree.into()),
            })
        })
        .collect())
}

#[tauri::command]
pub async fn git_refs(root: String) -> Result<Vec<Ref>, String> {
    super::run::blocking(move || list(&root)).await
}

fn args(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
}

/// A new branch at `start` (a branch or commit), switched to when `checkout` is set.
#[tauri::command]
pub async fn git_create_branch(
    root: String,
    branch: String,
    start: String,
    checkout: bool,
) -> Result<(), String> {
    let (branch, start) = (name(branch)?, name(start)?);
    // A local branch started from a remote one tracks it only when the names match.
    let command: &[&str] = if checkout {
        &["switch", "--no-track", "-c"]
    } else {
        &["branch", "--no-track"]
    };
    let mut all = args(command);
    all.extend([branch, start]);
    write(root, all).await
}

/// What happens to uncommitted work on the way to another branch.
#[derive(serde::Deserialize, Clone, Copy, Debug, PartialEq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// It comes along, and git refuses when it cannot.
    #[default]
    Keep,
    /// Set aside in a stash, new files included.
    Stash,
    /// Edits to tracked files are lost. New files stay, and the switch is refused if one is in
    /// the way.
    Discard,
    /// Like `Discard`, and new files in the way are overwritten.
    Force,
}

/// Untracked files that the branch has its own version of.
fn in_the_way(root: &str, remote: Option<&str>, branch: &str) -> Result<Vec<String>, String> {
    let top = read(root, &["rev-parse", "--show-toplevel"])?;
    let top = top.trim_end();
    let local = format!("refs/heads/{branch}");
    let target = if git(top, &["show-ref", "--verify", "-q", &local]).is_some() {
        local
    } else if let Some(remote) = remote {
        format!("refs/remotes/{remote}/{branch}")
    } else {
        // A name that only exists on a remote, which `git switch` finds by itself.
        list(top)?
            .into_iter()
            .find(|r| r.remote.is_some() && r.name == branch)
            .map_or(local, |r| r.full)
    };
    let theirs = read(top, &["ls-tree", "-r", "-z", "--name-only", &target, "--"])?;
    let theirs: std::collections::HashSet<&str> = theirs.split_terminator('\0').collect();
    let mine = read(top, &["ls-files", "-z", "--others", "--exclude-standard"])?;
    Ok(mine
        .split_terminator('\0')
        .filter(|path| theirs.contains(path))
        .map(Into::into)
        .collect())
}

fn switch(root: &str, remote: Option<&str>, branch: &str, mode: Mode) -> Result<(), String> {
    let mut all = vec!["switch"];
    if matches!(mode, Mode::Discard | Mode::Force) {
        all.push("--discard-changes");
    }
    // `--discard-changes` also overwrites untracked files, which only `Force` may do.
    if mode == Mode::Discard {
        let found = in_the_way(root, remote, branch)?;
        if !found.is_empty() {
            return Err(format!(
                "The following untracked working tree files would be overwritten by checkout:\n{}",
                found.join("\n")
            ));
        }
    }
    let local = format!("refs/heads/{branch}");
    let start = remote
        .filter(|_| git(root, &["show-ref", "--verify", "-q", &local]).is_none())
        .map(|remote| format!("{remote}/{branch}"));
    match &start {
        Some(start) => all.extend(["--track", start]),
        None => all.push(branch),
    }
    change(root, &all, None).map(|_| ())
}

/// Switches to `branch` and brings it up to date: with `remote`, up to `<remote>/<branch>`,
/// else up to its upstream. Only ever fast-forwards. The note says why it could not.
pub fn checkout(
    root: &str,
    remote: Option<&str>,
    branch: &str,
    mode: Mode,
) -> Result<Option<String>, String> {
    if mode == Mode::Stash {
        let latest = || git(root, &["rev-parse", "-q", "--verify", "refs/stash"]);
        let before = latest();
        let message = format!("Before checkout of {branch}");
        let stash = ["stash", "push", "--include-untracked", "-m", &message];
        change(root, &stash, None)?;
        let stashed = latest() != before;
        return match checkout(root, remote, branch, Mode::Keep) {
            Ok(note) => Ok(note),
            Err(why) => {
                // Nothing moved, so the work goes back where it was.
                if stashed {
                    change(root, &["stash", "pop", "--index", "--quiet"], None)?;
                }
                Err(why)
            }
        };
    }
    let local = format!("refs/heads/{branch}");
    let new = git(root, &["show-ref", "--verify", "-q", &local]).is_none();
    switch(root, remote, branch, mode)?;
    // A branch just made from the remote one is up to date.
    if remote.is_some() && new {
        return Ok(None);
    }

    let spec = format!("{branch}@{{upstream}}");
    let upstream = git(root, &["rev-parse", "--symbolic-full-name", &spec])
        .map(|full| full.trim_end().to_owned())
        .filter(|full| !full.is_empty());
    let target = match remote {
        Some(remote) => format!("refs/remotes/{remote}/{branch}"),
        None => match &upstream {
            // A deleted upstream leaves nothing to follow.
            Some(full) if git(root, &["show-ref", "--verify", "-q", full]).is_some() => {
                full.clone()
            }
            _ => return Ok(None),
        },
    };
    let shown = target
        .trim_start_matches("refs/remotes/")
        .trim_start_matches("refs/heads/");
    let range = format!("HEAD...{target}");
    let counts = read(root, &["rev-list", "--left-right", "--count", &range, "--"])?;
    let mut counts = counts
        .split_whitespace()
        .map(|n| n.parse::<u32>().unwrap_or(0));
    let (ahead, behind) = (counts.next().unwrap_or(0), counts.next().unwrap_or(0));
    if behind == 0 {
        return Ok(None);
    }
    if upstream.as_deref().is_some_and(|full| full != target) {
        return Ok(Some(format!(
            "Switched to {branch}. It tracks another branch, so it was not moved to {shown}."
        )));
    }
    if ahead > 0 {
        return Ok(Some(format!(
            "Switched to {branch}. It and {shown} both have new commits ({ahead} and {behind}), so it was not updated. Use Pull to combine them."
        )));
    }
    Ok(
        change(root, &["merge", "--ff-only", "--quiet", &target], None)
            .err()
            .map(|why| {
                format!("Switched to {branch}, but it could not be updated to {shown}.\n\n{why}")
            }),
    )
}

#[tauri::command]
pub async fn git_checkout(
    root: String,
    remote: Option<String>,
    branch: String,
    mode: Mode,
) -> Result<Option<String>, String> {
    let (remote, branch) = (remote.map(name).transpose()?, name(branch)?);
    blocking(move || checkout(&root, remote.as_deref(), &branch, mode)).await
}

#[tauri::command]
pub async fn git_rename_branch(root: String, branch: String, to: String) -> Result<(), String> {
    let (branch, to) = (name(branch)?, name(to)?);
    write(root, args(&["branch", "-m", &branch, &to])).await
}

/// Fast-forwards local branches that are only behind their upstream, without switching to them.
/// Only `branch` when given, else every one except the current branch and those checked out in
/// another worktree. Returns the names updated. Run a fetch first for what the remote has now.
#[tauri::command]
pub async fn git_update_branches(root: String, branch: Option<String>) -> Result<Vec<String>, String> {
    blocking(move || update(&root, branch.as_deref())).await
}

pub fn update(root: &str, branch: Option<&str>) -> Result<Vec<String>, String> {
    let mut done = Vec::new();
    for r in list(root)? {
        let behind = r.track.contains("behind") && !r.track.contains("ahead");
        let wanted = branch.map_or(true, |b| b == r.name);
        if r.remote.is_some() || r.current || r.worktree.is_some() || !behind || !wanted {
            continue;
        }
        let spec = format!("refs/remotes/{}:refs/heads/{}", r.upstream, r.name);
        change(root, &["fetch", "--no-tags", ".", &spec], None)?;
        done.push(r.name);
    }
    Ok(done)
}

/// How many commits only this local branch reaches: what deleting it would orphan.
pub fn unique(root: &str, branch: &str) -> Result<u32, String> {
    let full = format!("refs/heads/{branch}");
    // `--branches` matches its exclusions without the `refs/heads/` part.
    let exclude = format!("--exclude={branch}");
    let count = read(
        root,
        &[
            "rev-list",
            "--count",
            &full,
            "--not",
            &exclude,
            "--branches",
            "--tags",
            "--remotes",
            "--",
        ],
    )?;
    count.trim().parse().map_err(|_| "Unexpected output".into())
}

#[tauri::command]
pub async fn git_unique_commits(root: String, branch: String) -> Result<u32, String> {
    unique(&root, &name(branch)?)
}

/// `force` is needed to drop commits that no other branch or tag has.
pub fn delete(root: &str, branch: &str, force: bool) -> Result<(), String> {
    if !force && unique(root, branch)? > 0 {
        return Err(format!("{branch} has commits that nothing else has"));
    }
    // `-D`, because `-d` only looks at HEAD and the upstream; the check above looks at all.
    change(root, &["branch", "-D", branch], None).map(|_| ())
}

#[tauri::command]
pub async fn git_delete_branch(root: String, branch: String, force: bool) -> Result<(), String> {
    let branch = name(branch)?;
    blocking(move || delete(&root, &branch, force)).await
}

#[tauri::command]
pub async fn git_delete_remote_branch(
    root: String,
    remote: String,
    branch: String,
) -> Result<(), String> {
    let (remote, branch) = (name(remote)?, name(branch)?);
    let full = format!("refs/heads/{branch}");
    write(root, args(&["push", &remote, "--delete", &full])).await
}
