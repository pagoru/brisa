use notify::{RecommendedWatcher, RecursiveMode, Watcher as _};
use std::{collections::HashMap, fs, path::Path, sync::Mutex};
use tauri::{AppHandle, Emitter, State, ipc::Response};

type Result<T> = std::result::Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(serde::Serialize)]
pub struct Entry {
    name: String,
    path: String,
    dir: bool,
}

/// One directory level, folders first. The tree loads children on demand.
#[tauri::command]
pub async fn read_dir(path: String) -> Result<Vec<Entry>> {
    let mut entries: Vec<Entry> = fs::read_dir(path)
        .map_err(err)?
        .filter_map(|e| e.ok())
        .map(|e| Entry {
            name: e.file_name().to_string_lossy().into_owned(),
            path: e.path().to_string_lossy().into_owned(),
            dir: e.path().is_dir(),
        })
        .filter(|e| !matches!(e.name.as_str(), ".git" | ".idea" | ".brisa" | ".DS_Store"))
        .collect();
    entries.sort_by_key(|e| (!e.dir, e.name.to_lowercase()));
    Ok(entries)
}

#[tauri::command]
pub async fn read_file(path: String) -> Result<String> {
    if fs::metadata(&path).map_err(err)?.len() > 20_000_000 {
        return Err("File is larger than 20 MB".into());
    }
    String::from_utf8(fs::read(path).map_err(err)?).map_err(|_| "Not a UTF-8 text file".into())
}

#[tauri::command]
pub async fn read_bytes(path: String) -> Result<Response> {
    fs::read(path).map(Response::new).map_err(err)
}

#[tauri::command]
pub async fn write_file(path: String, content: String) -> Result<()> {
    fs::write(path, content).map_err(err)
}

/// Only something inside the project, never the project itself.
fn inside(root: &str, path: &str) -> bool {
    use std::path::Component::ParentDir;
    let (root, path) = (Path::new(root), Path::new(path));
    path != root && path.starts_with(root) && !path.components().any(|c| c == ParentDir)
}

/// Moves a file, or a folder with everything in it, to the system's Trash.
#[tauri::command]
pub async fn trash_path(root: String, path: String) -> Result<()> {
    if !inside(&root, &path) {
        return Err(format!("{path} is not inside the project"));
    }
    #[allow(unused_mut)]
    let mut context = trash::TrashContext::default();
    // The default asks Finder to do it, which needs a permission to control Finder.
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        context.set_delete_method(DeleteMethod::NsFileManager);
    }
    context.delete(path).map_err(err)
}

const LIST_LIMIT: usize = 20_000;

/// Every file of the project, relative to it, for the file search.
#[tauri::command]
pub async fn list_files(root: String) -> Vec<String> {
    if let Some(mut found) = crate::git::list(&root) {
        found.retain(|path| !path.split('/').any(|part| part == ".idea"));
        found.truncate(LIST_LIMIT);
        return found;
    }
    // Outside git: walk the folder, skipping what is never edited by hand.
    let mut found = Vec::new();
    let mut folders = vec![std::path::PathBuf::from(&root)];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
            if found.len() == LIST_LIMIT {
                return found;
            }
            let name = entry.file_name();
            let skip = [
                ".git",
                ".idea",
                ".brisa",
                ".DS_Store",
                "node_modules",
                "target",
            ];
            if skip.iter().any(|s| name == *s) {
                continue;
            }
            // `file_type` does not follow links, so a link cycle cannot trap the walk.
            if entry.file_type().is_ok_and(|t| t.is_dir()) {
                folders.push(entry.path());
            } else if let Ok(path) = entry.path().strip_prefix(&root) {
                found.push(path.to_string_lossy().into_owned());
            }
        }
    }
    found
}

/// Layout and open files live in `<project>/.brisa/workspace.json`, which ignores itself.
#[tauri::command]
pub async fn load_workspace(root: String) -> Option<String> {
    fs::read_to_string(Path::new(&root).join(".brisa/workspace.json")).ok()
}

#[tauri::command]
pub async fn save_workspace(root: String, json: String) -> Result<()> {
    // A late save must not bring back a temporary project that was moved or deleted.
    if !Path::new(&root).is_dir() {
        return Ok(());
    }
    let dir = Path::new(&root).join(".brisa");
    fs::create_dir_all(&dir).map_err(err)?;
    if !dir.join(".gitignore").exists() {
        fs::write(dir.join(".gitignore"), "*\n").map_err(err)?;
    }
    fs::write(dir.join("workspace.json"), json).map_err(err)
}

/// The project history entries whose folder is gone.
#[tauri::command]
pub async fn missing_folders(paths: Vec<String>) -> Vec<String> {
    paths
        .into_iter()
        .filter(|p| !Path::new(p).is_dir())
        .collect()
}

/// The folder given on the command line, as in `brisa .`, or a new one for `brisa --temp`.
#[tauri::command]
pub fn initial_project(app: AppHandle) -> Option<String> {
    let path = std::env::args().nth(1)?;
    if path == "--temp" {
        return crate::temp::launched(&app);
    }
    let path = fs::canonicalize(path).ok().filter(|p| p.is_dir())?;
    Some(path.to_string_lossy().into_owned())
}

#[derive(Default)]
pub struct Watcher(Mutex<HashMap<String, RecommendedWatcher>>);

/// Emits `fs-changed` with the project root for any change in it. The UI debounces.
#[tauri::command]
pub fn watch(root: String, app: AppHandle, state: State<Watcher>) -> Result<()> {
    let changed = root.clone();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        let Ok(event) = event else { return };
        if event.kind.is_access()
            || event
                .paths
                .iter()
                .all(|p| p.components().any(|c| c.as_os_str() == ".brisa"))
        {
            return;
        }
        let _ = app.emit("fs-changed", &changed);
    })
    .map_err(err)?;
    watcher
        .watch(Path::new(&root), RecursiveMode::Recursive)
        .map_err(err)?;
    state.0.lock().unwrap().insert(root, watcher);
    Ok(())
}

#[tauri::command]
pub fn unwatch(root: String, state: State<Watcher>) {
    state.0.lock().unwrap().remove(&root);
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_deletes_inside_the_project() {
        assert!(super::inside("/a/p", "/a/p/src/x.ts"));
        for path in ["/a/p", "/a/p/", "/a", "/a/px/y", "/a/p/../other"] {
            assert!(!super::inside("/a/p", path), "{path}");
        }
    }
}
