//! Talking to remotes, and the stash.

use super::{
    history::{Outcome, start},
    run::{self, blocking, git, name, read},
};

fn args(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
}

/// Fetches every remote and forgets branches deleted there. Local branches stay. In the
/// `background` nothing may open a window to ask for a password, and a folder without a
/// repository has nothing to fetch.
#[tauri::command]
pub async fn git_fetch(root: String, background: bool) -> Result<(), String> {
    blocking(move || {
        if background && super::trust::outside(&root) {
            return Ok(());
        }
        let quiet: &[(&str, &str)] = if background {
            &[
                ("SSH_ASKPASS_REQUIRE", "never"),
                ("GIT_ASKPASS", "true"),
                ("GCM_INTERACTIVE", "never"),
            ]
        } else {
            &[]
        };
        let hooks: &[&str] = if background { &run::NO_HOOKS } else { &[] };
        run::full(&root, &[hooks, &["fetch", "--all", "--prune"]].concat(), quiet).map(|_| ())
    })
    .await
}

#[tauri::command]
pub async fn git_pull(root: String, rebase: bool) -> Result<Outcome, String> {
    let how = if rebase { "--rebase" } else { "--no-rebase" };
    let all = ["pull", "--prune", "--autostash", "--no-edit", how];
    blocking(move || start(&root, &all, &[])).await
}

#[derive(serde::Serialize, Debug)]
pub struct Push {
    remote: String,
    branch: String,
    /// The remote branch does not exist yet.
    pub new: bool,
    /// Subjects of the commits it would get, newest first.
    pub commits: Vec<String>,
    /// Commits only the remote branch has: pushing needs force, and removes them.
    pub behind: u32,
}

/// Where a push of `branch` goes, and whether it is new there: its own remote, or else `origin` or the first one.
fn destination(root: &str, branch: &str) -> Result<(String, bool), String> {
    let remotes = read(root, &["remote"])?;
    let remotes: Vec<&str> = remotes.lines().collect();
    let tracked = git(
        root,
        &["config", "--get", &format!("branch.{branch}.remote")],
    );
    let remote = tracked
        .as_deref()
        .map(str::trim_end)
        .filter(|r| remotes.contains(r))
        .or_else(|| remotes.contains(&"origin").then_some("origin"))
        .or_else(|| remotes.first().copied())
        .ok_or("This repository has no remote")?
        .to_owned();
    let new = git(root, &["show-ref", "--verify", "-q", &format!("refs/remotes/{remote}/{branch}")]).is_none();
    Ok((remote, new))
}

/// What tells git the commits that a push sends.
fn to_push(remote: &str, there: &str, new: bool) -> Vec<String> {
    if new {
        vec!["HEAD".into(), "--not".into(), format!("--remotes={remote}")]
    } else {
        vec!["HEAD".into(), format!("^{there}")]
    }
}

/// How many commits a push of `branch` would send, as of the last fetch. `None` without a remote.
pub fn ahead(root: &str, branch: &str) -> Option<u32> {
    let (remote, new) = destination(root, branch).ok()?;
    let mut count = vec!["rev-list", "--count"];
    let not = to_push(&remote, &format!("refs/remotes/{remote}/{branch}"), new);
    count.extend(not.iter().map(String::as_str));
    count.push("--");
    git(root, &count)?.trim().parse().ok()
}

/// What pushing the current branch would do. It goes to the branch of the same name, on the
/// remote it tracks, else `origin`, else the only one.
pub fn push_plan(root: &str) -> Result<Push, String> {
    let branch = git(root, &["symbolic-ref", "--short", "-q", "HEAD"])
        .ok_or("No branch is checked out, so there is nothing to push")?;
    let branch = branch.trim_end().to_owned();
    let (remote, new) = destination(root, &branch)?;
    let there = format!("refs/remotes/{remote}/{branch}");
    let mut log = vec!["log", "--format=%s", "--max-count=200"];
    let not = to_push(&remote, &there, new);
    log.extend(not.iter().map(String::as_str));
    log.push("--");
    let commits = read(root, &log)?.lines().map(Into::into).collect();
    let behind = if new {
        0
    } else {
        let count = read(
            root,
            &["rev-list", "--count", &format!("HEAD..{there}"), "--"],
        )?;
        count.trim().parse().unwrap_or(0)
    };
    Ok(Push {
        remote,
        branch,
        new,
        commits,
        behind,
    })
}

#[tauri::command]
pub async fn git_push_plan(root: String) -> Result<Push, String> {
    blocking(move || push_plan(&root)).await
}

/// `force` overwrites the remote branch, but only if it still is what was last fetched and
/// that is something this branch has seen.
#[tauri::command]
pub async fn git_push(
    root: String,
    remote: String,
    branch: String,
    force: bool,
) -> Result<(), String> {
    let (remote, branch) = (name(remote)?, name(branch)?);
    let refspec = format!("refs/heads/{branch}:refs/heads/{branch}");
    let mut all = args(&["push", "--set-upstream"]);
    if force {
        all.extend(args(&["--force-with-lease", "--force-if-includes"]));
    }
    all.extend([remote, refspec]);
    run::write(root, all).await
}

/// Sets every uncommitted change aside, or brings the latest ones back.
#[tauri::command]
pub async fn git_stash(root: String, pop: bool) -> Result<(), String> {
    let all: &[&str] = if pop {
        &["stash", "pop"]
    } else {
        &["stash", "push", "--include-untracked"]
    };
    run::write(root, args(all)).await
}
