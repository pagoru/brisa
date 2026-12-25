//! Files for plugins: what the other commands do not do. The UI checks the permissions.

use super::{Result, err};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;
use std::{
    collections::HashSet,
    fs,
    path::{Component, Path, PathBuf},
    time::UNIX_EPOCH,
};

#[derive(Serialize)]
pub struct Info {
    /// Whole, with `/`.
    path: String,
    folder: bool,
    size: u64,
    /// In milliseconds, as JavaScript counts.
    changed: u64,
    ignored: bool,
}

fn info(path: &Path, ignored: bool) -> Option<Info> {
    let about = fs::metadata(path).ok()?;
    let changed = about.modified().ok().and_then(|time| time.duration_since(UNIX_EPOCH).ok());
    Some(Info {
        path: path.to_string_lossy().replace('\\', "/"),
        folder: about.is_dir(),
        size: if about.is_dir() { 0 } else { about.len() },
        changed: changed.map_or(0, |time| time.as_millis() as u64),
        ignored,
    })
}

#[tauri::command]
pub async fn plugin_file_info(path: String) -> Option<Info> {
    info(Path::new(&path), false)
}

/// Where a path leads once links are followed, also when its end is not there yet. `None` for a link that leads nowhere.
pub fn real(path: &Path) -> Option<PathBuf> {
    if let Ok(found) = fs::canonicalize(path) {
        return Some(found);
    }
    // Something is there, but it cannot be followed.
    if fs::symlink_metadata(path).is_ok() {
        return None;
    }
    let name = path.components().next_back().filter(|part| matches!(part, Component::Normal(_)))?;
    Some(real(path.parent()?)?.join(name))
}

#[tauri::command]
pub async fn plugin_real_paths(paths: Vec<String>) -> Vec<Option<String>> {
    let shown = |path: PathBuf| {
        let text = path.to_string_lossy().replace('\\', "/");
        // The long form that Windows gives.
        text.strip_prefix("//?/UNC/").map(|rest| format!("//{rest}")).or_else(|| text.strip_prefix("//?/").map(str::to_owned)).unwrap_or(text)
    };
    paths.iter().map(|path| real(Path::new(path)).map(shown)).collect()
}

/// What is right inside a folder.
#[tauri::command]
pub async fn plugin_folder(path: String) -> Result<Vec<Info>> {
    let entries = fs::read_dir(&path).map_err(|e| format!("{path}: {e}"))?;
    let mut all: Vec<_> = entries.flatten().filter_map(|entry| info(&entry.path(), false)).collect();
    all.sort_by(|a, b| b.folder.cmp(&a.folder).then_with(|| a.path.cmp(&b.path)));
    Ok(all)
}

fn walk(root: &str, ignored: bool) -> impl Iterator<Item = std::path::PathBuf> {
    ignore::WalkBuilder::new(root)
        .hidden(false)
        .ignore(!ignored)
        .git_ignore(!ignored)
        .git_exclude(!ignored)
        .git_global(!ignored)
        .require_git(false)
        .filter_entry(|entry| entry.file_name() != ".git")
        .build()
        .flatten()
        .filter(|entry| entry.file_type().is_some_and(|kind| kind.is_file()))
        .map(ignore::DirEntry::into_path)
}

/// Every file of a project, with those that git ignores when asked.
#[tauri::command]
pub async fn plugin_files(root: String, ignored: bool) -> Vec<Info> {
    let known: HashSet<_> = if ignored { walk(&root, false).collect() } else { HashSet::new() };
    walk(&root, ignored).filter_map(|path| info(&path, ignored && !known.contains(&path))).collect()
}

/// Writes bytes, given as base64, and makes the folders that miss.
#[tauri::command]
pub async fn plugin_write_bytes(path: String, bytes: String) -> Result<()> {
    let bytes = STANDARD.decode(bytes).map_err(err)?;
    let path = Path::new(&path);
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder).map_err(err)?;
    }
    fs::write(path, bytes).map_err(|e| format!("{}: {e}", path.display()))
}

#[tauri::command]
pub async fn plugin_make_folder(path: String) -> Result<()> {
    fs::create_dir_all(&path).map_err(|e| format!("{path}: {e}"))
}

/// Moves a file, never over another one.
#[tauri::command]
pub async fn plugin_move(from: String, to: String, copy: bool) -> Result<()> {
    if Path::new(&to).exists() {
        return Err(format!("{to} is there already"));
    }
    if let Some(folder) = Path::new(&to).parent() {
        fs::create_dir_all(folder).map_err(err)?;
    }
    let done = if copy { fs::copy(&from, &to).map(drop) } else { fs::rename(&from, &to) };
    done.map_err(|e| format!("{from}: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn follows_links_to_where_they_lead() {
        let root = std::env::temp_dir().join(format!("brisa-plugin-real-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("a/b")).unwrap();
        fs::create_dir_all(root.join("other")).unwrap();
        let root = fs::canonicalize(root).unwrap();
        std::os::unix::fs::symlink(root.join("other"), root.join("a/link")).unwrap();
        std::os::unix::fs::symlink(root.join("gone"), root.join("a/lost")).unwrap();
        assert_eq!(real(&root.join("a/b/new/file.ts")), Some(root.join("a/b/new/file.ts")));
        assert_eq!(real(&root.join("a/link/new.ts")), Some(root.join("other/new.ts")));
        assert_eq!(real(&root.join("a/lost")), None);
        assert_eq!(real(&root.join("a/lost/new.ts")), None);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn tells_ignored_files_apart() {
        let root = std::env::temp_dir().join(format!("brisa-plugin-files-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("dist")).unwrap();
        for (path, text) in [(".gitignore", "dist\n"), ("a.ts", "1"), ("dist/a.js", "22")] {
            fs::write(root.join(path), text).unwrap();
        }
        let ask = |ignored| {
            let mut found: Vec<_> = tauri::async_runtime::block_on(plugin_files(root.to_string_lossy().into(), ignored))
                .into_iter()
                .map(|it| (it.path.rsplit('/').next().unwrap().to_owned(), it.size, it.ignored))
                .collect();
            found.sort();
            found
        };
        assert_eq!(ask(false), [(".gitignore".into(), 5, false), ("a.ts".into(), 1, false)]);
        assert_eq!(ask(true).last().unwrap(), &("a.ts".into(), 1, false));
        assert!(ask(true).contains(&("a.js".into(), 2, true)));
        fs::remove_dir_all(root).unwrap();
    }
}
