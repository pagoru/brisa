//! Finds the files that define a project's commands, in the project and its sub-projects.

use std::{fs, path::Path};

const MANIFESTS: [&str; 3] = ["package.json", "deno.json", "deno.jsonc"];
/// Their presence says which package manager runs the scripts.
const LOCKS: [&str; 6] = [
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "bun.lock",
    "bun.lockb",
    "deno.lock",
];
const SKIP: [&str; 6] = [
    "node_modules",
    "dist",
    "build",
    "target",
    "coverage",
    "vendor",
];

#[derive(serde::Serialize)]
pub struct Manifest {
    dir: String,
    name: String,
    /// Empty for lock files.
    content: String,
}

fn walk(dir: &Path, depth: u8, found: &mut Vec<Manifest>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.filter_map(|e| e.ok()) {
        let name = entry.file_name().to_string_lossy().into_owned();
        // `file_type` does not follow links, so a link cannot make the walk loop.
        let is_dir = entry.file_type().is_ok_and(|t| t.is_dir());
        if is_dir {
            if depth > 0 && !name.starts_with('.') && !SKIP.contains(&name.as_str()) {
                walk(&entry.path(), depth - 1, found);
            }
            continue;
        }
        let manifest = MANIFESTS.contains(&name.as_str());
        if !manifest && !LOCKS.contains(&name.as_str()) {
            continue;
        }
        found.push(Manifest {
            dir: dir.to_string_lossy().into_owned(),
            content: if manifest {
                fs::read_to_string(entry.path()).unwrap_or_default()
            } else {
                String::new()
            },
            name,
        });
    }
}

#[tauri::command]
pub async fn find_manifests(root: String) -> Vec<Manifest> {
    let mut found = Vec::new();
    walk(Path::new(&root), 6, &mut found);
    found
}
