//! Git: file states for the tree, and the branches for the title bar.

use std::{collections::HashMap, process::Command};

fn git(root: &str, args: &[&str]) -> Option<String> {
    // No optional locks: refreshing the index would wake the file watcher, which asks again.
    let output = Command::new("git")
        .arg("--no-optional-locks")
        .args(["-C", root])
        .args(args)
        .output()
        .ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

/// Absolute path to `modified`, `added`, `untracked` or `ignored`. Empty outside a git repository.
#[tauri::command]
pub async fn git_status(root: String) -> HashMap<String, &'static str> {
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

#[derive(serde::Serialize)]
pub struct Branches {
    /// Empty when no branch is checked out (detached HEAD).
    current: String,
    /// Local branches, then branches that only exist on a remote.
    local: Vec<String>,
    remote: Vec<String>,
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
#[tauri::command]
pub async fn git_branches(root: String) -> Option<Branches> {
    git(&root, &["rev-parse", "--git-dir"])?;
    let current = git(&root, &["symbolic-ref", "--short", "-q", "HEAD"]).unwrap_or_default();
    let local = refs(&root, "refs/heads/");
    let mut remote: Vec<String> = refs(&root, "refs/remotes/")
        .iter()
        // `origin/name` becomes `name`, which `git switch` turns into a tracking branch.
        .filter_map(|name| name.split_once('/').map(|(_, branch)| branch.to_owned()))
        .filter(|name| name != "HEAD" && !local.contains(name))
        .collect();
    remote.sort();
    remote.dedup();
    Some(Branches {
        current: current.trim_end().to_owned(),
        local,
        remote,
    })
}

/// Fails, and changes nothing, when git refuses (for example over uncommitted changes).
#[tauri::command]
pub async fn git_switch(root: String, branch: String) -> Result<(), String> {
    if branch.starts_with('-') {
        return Err("Invalid branch name".into());
    }
    let output = Command::new("git")
        .args(["-C", &root, "switch", &branch])
        .output()
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        return Ok(());
    }
    Err(String::from_utf8_lossy(&output.stderr).trim().to_owned())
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
