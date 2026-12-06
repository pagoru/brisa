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
    list(&root)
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

/// Switches to `branch` and brings it up to date: with `remote`, up to `<remote>/<branch>`,
/// else up to its upstream. Only ever fast-forwards. The note says why it could not.
pub fn checkout(root: &str, remote: Option<&str>, branch: &str) -> Result<Option<String>, String> {
    let local = format!("refs/heads/{branch}");
    if let Some(remote) = remote {
        if git(root, &["show-ref", "--verify", "-q", &local]).is_none() {
            let start = format!("{remote}/{branch}");
            return change(root, &["switch", "--track", &start], None).map(|_| None);
        }
    }
    change(root, &["switch", branch], None)?;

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
) -> Result<Option<String>, String> {
    let (remote, branch) = (remote.map(name).transpose()?, name(branch)?);
    blocking(move || checkout(&root, remote.as_deref(), &branch)).await
}

#[tauri::command]
pub async fn git_rename_branch(root: String, branch: String, to: String) -> Result<(), String> {
    let (branch, to) = (name(branch)?, name(to)?);
    write(root, args(&["branch", "-m", &branch, &to])).await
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
