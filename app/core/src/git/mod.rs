//! Git, by running the `git` command line: hooks, credentials and config behave as in a
//! terminal. This file has what the tree and title bar need; the Git card uses the modules.

pub mod branches;
pub mod changes;
pub mod diff;
pub mod history;
pub mod log;
pub mod run;
pub mod runs;
pub mod sync;
#[cfg(test)]
mod tests;
pub mod trust;

use run::git;
use std::collections::HashMap;

/// Absolute path to `modified`, `added`, `untracked` or `ignored`. Empty outside a git repository.
fn git_status_now(root: String) -> HashMap<String, &'static str> {
    let Some(prefix) = git(&root, &["rev-parse", "--show-prefix"]) else {
        return HashMap::new();
    };
    let prefix = prefix.trim_end();
    let args = [
        "status",
        "--porcelain",
        "-z",
        "--untracked-files=all",
        "--ignored=matching",
        "--",
        ".",
    ];
    let output = git(&root, &args).unwrap_or_default();

    let mut found = HashMap::new();
    let mut records = output.split('\0');
    while let Some(record) = records.next() {
        let Some((code, path)) = record.split_at_checked(3) else {
            continue;
        };
        // A rename or copy is followed by the old path.
        if code.starts_with(['R', 'C']) {
            records.next();
        }
        let status = match &code[..2] {
            "!!" => "ignored",
            "??" => "untracked",
            c if c.starts_with('A') => "added",
            _ => "modified",
        };
        if let Some(path) = path.strip_prefix(prefix) {
            let path = path.trim_end_matches('/');
            found.insert(format!("{root}/{path}"), status);
        }
    }
    found
}

#[tauri::command]
pub async fn git_status(root: String) -> HashMap<String, &'static str> {
    crate::git::run::blocking(move || Ok(git_status_now(root))).await.unwrap_or_default()
}

#[derive(serde::Serialize)]
pub struct Branches {
    /// Empty when no branch is checked out (detached HEAD).
    current: String,
    /// Local branches, then branches that only exist on a remote.
    local: Vec<String>,
    remote: Vec<String>,
}

/// What the current branch can do with a remote.
#[derive(serde::Serialize)]
pub struct Syncing {
    /// Commits that a push would send; `None` without a branch or a remote.
    ahead: Option<u32>,
    /// The branch follows one of a remote, which may not be fetched yet.
    follows: bool,
    /// The repository has somewhere to push to.
    remotes: bool,
}

fn refs(root: &str, prefix: &str) -> Vec<String> {
    let args = ["for-each-ref", "--format=%(refname)", prefix];
    let output = git(root, &args).unwrap_or_default();
    output
        .lines()
        .filter_map(|line| line.strip_prefix(prefix))
        .map(str::to_owned)
        .collect()
}

/// `None` outside a git repository.
fn git_branches_now(root: &str) -> Option<Branches> {
    git(root, &["rev-parse", "--git-dir"])?;
    let current = git(root, &["symbolic-ref", "--short", "-q", "HEAD"]).unwrap_or_default();
    let local = refs(root, "refs/heads/");
    let mut remote: Vec<String> = refs(root, "refs/remotes/")
        .iter()
        // `origin/name` becomes `name`, which `git switch` turns into a tracking branch.
        .filter_map(|name| name.split_once('/').map(|(_, branch)| branch.to_owned()))
        .filter(|name| name != "HEAD" && !local.contains(name))
        .collect();
    remote.sort();
    remote.dedup();
    let current = current.trim_end().to_owned();
    Some(Branches {
        current,
        local,
        remote,
    })
}

/// Apart from the branches, which are read after each change of a file: this one counts commits.
fn syncing(root: &str) -> Syncing {
    let current = git(root, &["symbolic-ref", "--short", "-q", "HEAD"]).unwrap_or_default();
    let current = current.trim_end();
    let configured = |key: &str| git(root, &["config", "--get", &format!("branch.{current}.{key}")]).is_some();
    Syncing {
        ahead: if current.is_empty() { None } else { sync::ahead(root, current) },
        follows: !current.is_empty() && configured("remote") && configured("merge"),
        remotes: git(root, &["remote"]).is_some_and(|all| !all.trim().is_empty()),
    }
}

#[tauri::command]
pub async fn git_syncing(root: String) -> Result<Syncing, String> {
    crate::git::run::blocking(move || Ok(syncing(&root))).await
}

#[tauri::command]
pub async fn git_branches(root: String) -> Option<Branches> {
    crate::git::run::blocking(move || Ok(git_branches_now(&root))).await.unwrap_or_default()
}

/// Names of `folder` that git ignores. Empty outside a repository, and inside a folder that is ignored itself.
fn ignored_in_now(folder: &str) -> Vec<String> {
    let names = std::fs::read_dir(folder).into_iter().flatten().flatten();
    let mut input = String::from(".\0");
    for name in names {
        input.push_str(&name.file_name().to_string_lossy());
        input.push('\0');
    }
    // git fails when nothing is ignored, too.
    let output = run::bytes_with(folder, &["check-ignore", "-z", "--stdin"], input.into_bytes()).unwrap_or_default();
    let found: Vec<String> = String::from_utf8_lossy(&output).split_terminator('\0').map(str::to_owned).collect();
    if found.iter().any(|name| name == ".") {
        return Vec::new();
    }
    found
}

#[tauri::command]
pub async fn git_ignored_in(folder: String) -> Vec<String> {
    crate::git::run::blocking(move || Ok(ignored_in_now(&folder))).await.unwrap_or_default()
}

/// Tracked and untracked files that are not ignored, relative to `root`.
pub fn list(root: &str) -> Option<Vec<String>> {
    let args = [
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
    ];
    let output = git(root, &args)?;
    Some(output.split_terminator('\0').map(str::to_owned).collect())
}
