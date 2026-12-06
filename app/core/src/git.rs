//! Which files differ from the last commit, for the colors in the file tree.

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
