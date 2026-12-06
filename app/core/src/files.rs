use notify::{RecommendedWatcher, RecursiveMode, Watcher as _};
use std::{fs, path::Path, sync::Mutex};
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
        .filter(|e| !matches!(e.name.as_str(), ".git" | ".brisa" | ".DS_Store"))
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

/// Layout and open files live in `<project>/.brisa/workspace.json`, which ignores itself.
#[tauri::command]
pub async fn load_workspace(root: String) -> Option<String> {
    fs::read_to_string(Path::new(&root).join(".brisa/workspace.json")).ok()
}

#[tauri::command]
pub async fn save_workspace(root: String, json: String) -> Result<()> {
    let dir = Path::new(&root).join(".brisa");
    fs::create_dir_all(&dir).map_err(err)?;
    if !dir.join(".gitignore").exists() {
        fs::write(dir.join(".gitignore"), "*\n").map_err(err)?;
    }
    fs::write(dir.join("workspace.json"), json).map_err(err)
}

/// The folder given on the command line, as in `brisa .`.
#[tauri::command]
pub fn initial_project() -> Option<String> {
    let path = std::env::args().nth(1)?;
    let path = fs::canonicalize(path).ok().filter(|p| p.is_dir())?;
    Some(path.to_string_lossy().into_owned())
}

#[derive(Default)]
pub struct Watcher(Mutex<Option<RecommendedWatcher>>);

/// Emits `fs-changed` for any change in the project. The UI debounces.
#[tauri::command]
pub fn watch(root: String, app: AppHandle, state: State<Watcher>) -> Result<()> {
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
        let _ = app.emit("fs-changed", ());
    })
    .map_err(err)?;
    watcher
        .watch(Path::new(&root), RecursiveMode::Recursive)
        .map_err(err)?;
    *state.0.lock().unwrap() = Some(watcher);
    Ok(())
}
