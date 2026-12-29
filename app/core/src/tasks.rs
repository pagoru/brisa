//! Finds the files that define a project's commands, in the project and its sub-projects.

use std::{fs, path::Path};

const MANIFESTS: [&str; 16] = [
    "package.json",
    "deno.json",
    "deno.jsonc",
    "Cargo.toml",
    "composer.json",
    // Lua has no manifest: these say a project uses it.
    ".luarc.json",
    ".luarc.jsonc",
    "main.lua",
    "conf.lua",
    "pyproject.toml",
    "requirements.txt",
    "setup.py",
    "Pipfile",
    "pyrightconfig.json",
    "main.py",
    "manage.py",
];
/// Says that a Cargo package has a program to run, listed without content as the lock files are.
const PROGRAM: &str = "src/main.rs";
/// Says that a folder has a Python virtual environment, listed the same way.
const VENV: &str = ".venv/bin/python";
/// Their presence says which package manager runs the scripts.
const LOCKS: [&str; 8] = [
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "bun.lock",
    "bun.lockb",
    "deno.lock",
    "uv.lock",
    "poetry.lock",
];
const SKIP: [&str; 8] = [
    "node_modules",
    "dist",
    "build",
    "target",
    "coverage",
    "vendor",
    "venv",
    "__pycache__",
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
    if dir.join(VENV).is_file() {
        found.push(Manifest {
            dir: dir.to_string_lossy().into_owned(),
            name: VENV.into(),
            content: String::new(),
        });
    }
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
        if name == "Cargo.toml" && (dir.join(PROGRAM).is_file() || dir.join("src/bin").is_dir()) {
            found.push(Manifest {
                dir: dir.to_string_lossy().into_owned(),
                name: PROGRAM.into(),
                content: String::new(),
            });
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

/// Leaves out what a `.gitignore` ignores, such as a copy of the project in a build folder.
fn drop_ignored(root: &str, found: &mut Vec<Manifest>) {
    let paths: String = found
        .iter()
        .map(|m| format!("{}/{}\0", m.dir, m.name))
        .collect();
    // It fails when nothing is ignored, and outside git: both leave the list as it is.
    let args = ["check-ignore", "-z", "--stdin"];
    let Ok(ignored) = crate::git::run::change(root, &args, Some(&paths)) else {
        return;
    };
    let ignored: std::collections::HashSet<&str> = ignored.split_terminator('\0').collect();
    found.retain(|m| !ignored.contains(format!("{}/{}", m.dir, m.name).as_str()));
}

pub fn manifests(root: &str) -> Vec<Manifest> {
    let mut found = Vec::new();
    walk(Path::new(root), 6, &mut found);
    // Lock files only pick the package manager, ignored or not.
    let (mut files, locks): (Vec<_>, Vec<_>) = found
        .into_iter()
        .partition(|m| MANIFESTS.contains(&m.name.as_str()));
    drop_ignored(root, &mut files);
    files.extend(locks);
    files
}

fn find_manifests_now(root: String) -> Vec<Manifest> {
    manifests(&root)
}

#[tauri::command]
pub async fn find_manifests(root: String) -> Vec<Manifest> {
    crate::git::run::blocking(move || Ok(find_manifests_now(root))).await.unwrap_or_default()
}

#[cfg(test)]
mod tests {
    #[test]
    fn skips_what_nested_gitignores_leave_out() {
        let root = std::env::temp_dir().join(format!("brisa tasks {}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let write = |path: &str, text: &str| {
            let path = root.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        };
        write("package.json", "{}");
        write("web/.gitignore", "copy/\n");
        write("web/package.json", "{}");
        write("web/copy/package.json", "{}");
        let top = root.to_str().unwrap();
        crate::git::run::change(top, &["init", "-q"], None).unwrap();
        let found = super::manifests(top);
        assert_eq!(found.len(), 2);
        assert!(found.iter().all(|m| !m.dir.ends_with("copy")));
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn says_which_cargo_packages_have_a_program() {
        let root = std::env::temp_dir().join(format!("brisa cargo {}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        for path in [
            "a/Cargo.toml",
            "a/src/main.rs",
            "b/Cargo.toml",
            "b/src/lib.rs",
        ] {
            let path = root.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "").unwrap();
        }
        let found = super::manifests(root.to_str().unwrap());
        let count = |name: &str| found.iter().filter(|m| m.name == name).count();
        assert_eq!((count("Cargo.toml"), count("src/main.rs")), (2, 1));
        std::fs::remove_dir_all(&root).unwrap();
    }
}
