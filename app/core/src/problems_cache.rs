//! Keeps the problems found in each project in the app data folder (never in the project), so that
//! opening a project shows them at once. The client owns the format; this only stores the text.

use std::{
    fs,
    path::{Path, PathBuf},
    time::SystemTime,
};
use tauri::Manager;

/// One project's file may not be larger than this, and all of them together stay under `TOTAL_LIMIT`.
const FILE_LIMIT: usize = 8_000_000;
const TOTAL_LIMIT: u64 = 64_000_000;

fn folder(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("problems-cache"))
}

/// A stable file name for a project folder (FNV-1a, so it does not change between versions).
fn name(root: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in root.bytes() {
        hash = (hash ^ byte as u64).wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}.json")
}

fn write_in(dir: &Path, root: &str, data: &str) -> Result<(), String> {
    if data.len() > FILE_LIMIT {
        return Err("The problems cache is too large".into());
    }
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let file = dir.join(name(root));
    // Write beside it and rename, so a kill never leaves a half written file.
    let temp = file.with_extension("tmp");
    fs::write(&temp, data).map_err(|e| e.to_string())?;
    fs::rename(temp, &file).map_err(|e| e.to_string())?;
    evict(dir, &file);
    Ok(())
}

/// Deletes the least recently written projects until the folder fits, never the one just written.
fn evict(dir: &Path, keep: &Path) {
    let mut files: Vec<(SystemTime, u64, PathBuf)> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            Some((meta.modified().ok()?, meta.len(), e.path()))
        })
        .collect();
    files.sort();
    let mut total: u64 = files.iter().map(|f| f.1).sum();
    for (_, size, path) in files {
        if total <= TOTAL_LIMIT {
            break;
        }
        if path != keep && fs::remove_file(&path).is_ok() {
            total -= size;
        }
    }
}

#[tauri::command(async)]
pub fn problems_cache_read(app: tauri::AppHandle, root: String) -> Option<String> {
    fs::read_to_string(folder(&app).ok()?.join(name(&root))).ok()
}

#[tauri::command(async)]
pub fn problems_cache_write(
    app: tauri::AppHandle,
    root: String,
    data: String,
) -> Result<(), String> {
    write_in(&folder(&app)?, &root, &data)
}

/// Forgets every project's cache. Returns how many bytes were freed.
#[tauri::command(async)]
pub fn problems_cache_clear(app: tauri::AppHandle) -> u64 {
    let Ok(dir) = folder(&app) else { return 0 };
    let size = fs::read_dir(&dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.metadata().ok())
        .map(|m| m.len())
        .sum();
    let _ = fs::remove_dir_all(&dir);
    size
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_differ_per_project_and_stay_stable() {
        assert_ne!(name("/a"), name("/b"));
        assert_eq!(name("/a"), name("/a"));
    }

    #[test]
    fn writes_and_replaces_one_file_per_project() {
        let dir = std::env::temp_dir().join(format!("brisa-problems-{}", std::process::id()));
        write_in(&dir, "/a", "one").unwrap();
        write_in(&dir, "/a", "two").unwrap();
        assert_eq!(fs::read_to_string(dir.join(name("/a"))).unwrap(), "two");
        assert!(write_in(&dir, "/a", &"x".repeat(FILE_LIMIT + 1)).is_err());
        let _ = fs::remove_dir_all(dir);
    }
}
