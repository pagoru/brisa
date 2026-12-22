//! The user's `settings.json` and this computer's `settings.local.json`, shared by every project and
//! window. The UI parses and validates them.
use notify::{RecommendedWatcher, RecursiveMode, Watcher as _};
use std::{ffi::OsStr, fs, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Emitter, State};

type Result<T> = std::result::Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

const FILE: &str = "settings.json";
const LOCAL: &str = "settings.local.json";

/// `~/.config/brisa` on macOS and Linux (or `$XDG_CONFIG_HOME/brisa`), `%APPDATA%\brisa` on Windows.
pub fn folder() -> Result<PathBuf> {
    let var = |name| {
        std::env::var_os(name)
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
    };
    let base = if cfg!(windows) {
        var("APPDATA")
    } else {
        var("XDG_CONFIG_HOME").or_else(|| var("HOME").map(|home| home.join(".config")))
    };
    Ok(base.ok_or("No home folder")?.join("brisa"))
}

/// The real file, so that a symlink into a dotfiles repository stays a symlink.
fn target(file: &str) -> Result<PathBuf> {
    let path = folder()?.join(file);
    Ok(fs::canonicalize(&path).unwrap_or(path))
}

#[derive(serde::Serialize)]
pub struct File {
    path: String,
    /// `None` while the file does not exist.
    pub text: Option<String>,
}

#[derive(serde::Serialize)]
pub struct Settings {
    user: File,
    local: File,
}

pub fn read(name: &str) -> Result<File> {
    let path = folder()?.join(name);
    let text = match fs::read_to_string(&path) {
        Ok(text) => Some(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(format!("{}: {e}", path.display())),
    };
    Ok(File {
        path: path.to_string_lossy().into_owned(),
        text,
    })
}

#[tauri::command]
pub async fn settings_read() -> Result<Settings> {
    Ok(Settings {
        user: read(FILE)?,
        local: read(LOCAL)?,
    })
}

#[tauri::command]
pub async fn settings_write(text: String, local: bool) -> Result<()> {
    replace(if local { LOCAL } else { FILE }, &text)
}

/// Replaces a settings file with its migrated text, if it still holds `before`. With `version`, the
/// one the file was on, a copy stays beside it as `settings.json.v<version>`.
#[tauri::command]
pub async fn settings_migrate(
    before: String,
    after: String,
    local: bool,
    version: Option<u32>,
) -> Result<bool> {
    let name = if local { LOCAL } else { FILE };
    if read(name)?.text.as_deref() != Some(&*before) {
        return Ok(false);
    }
    if let Some(version) = version {
        replace(&format!("{name}.v{version}"), &before)?;
    }
    replace(name, &after)?;
    Ok(true)
}

const VIEWS: &str = "views.json";
/// The views of all projects that also follow the user between computers (settings sync carries it).
const VIEWS_SYNCED: &str = "views-synced.json";

fn views_file(synced: Option<bool>) -> &'static str {
    if synced == Some(true) {
        VIEWS_SYNCED
    } else {
        VIEWS
    }
}

/// The saved views of all projects: `views.json` stays on this computer, `views-synced.json` syncs.
#[tauri::command]
pub async fn views_read(synced: Option<bool>) -> Result<Option<String>> {
    Ok(read(views_file(synced))?.text)
}

#[tauri::command]
pub async fn views_write(text: String, synced: Option<bool>) -> Result<()> {
    replace(views_file(synced), &text)
}

/// Writes through a temporary file, so no reader ever sees half a file.
pub fn replace(name: &str, text: &str) -> Result<()> {
    fs::create_dir_all(folder()?).map_err(err)?;
    let target = target(name)?;
    let temporary = target.with_extension(format!("json.{}.tmp", std::process::id()));
    fs::write(&temporary, text).map_err(err)?;
    fs::rename(&temporary, &target).map_err(err)
}

/// The JSON Schema next to the settings, for completion in other editors.
#[tauri::command]
pub async fn settings_write_schema(text: String) -> Result<()> {
    let folder = folder()?;
    fs::create_dir_all(&folder).map_err(err)?;
    fs::write(folder.join("settings.schema.json"), text).map_err(err)
}

#[derive(Default)]
pub struct Watcher(Mutex<Option<RecommendedWatcher>>);

/// Emits `settings-changed` when either file is edited, created or deleted, and `schemes-changed`
/// for the color schemes.
#[tauri::command(async)]
pub fn settings_watch(app: AppHandle, state: State<Watcher>) -> Result<()> {
    let folder = folder()?;
    fs::create_dir_all(&folder).map_err(err)?;
    let targets = [target(FILE)?, target(LOCAL)?];
    let mut names: Vec<_> = targets
        .iter()
        .filter_map(|t| t.file_name().map(OsStr::to_owned))
        .collect();
    names.extend([FILE.into(), LOCAL.into()]);
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        let Ok(event) = event else { return };
        let scheme = |p: &PathBuf| {
            let folder = p.parent().and_then(|f| f.file_name());
            folder.is_some_and(|f| f == crate::schemes::FOLDER)
                && p.extension().is_some_and(|e| e == "json")
        };
        if !event.kind.is_access() && event.paths.iter().any(scheme) {
            let _ = app.emit("schemes-changed", ());
            return;
        }
        let ours = |p: &PathBuf| p.file_name().is_some_and(|f| names.iter().any(|n| n == f));
        if !event.kind.is_access() && event.paths.iter().any(ours) {
            let _ = app.emit("settings-changed", ());
        }
    })
    .map_err(err)?;
    watcher
        .watch(&folder, RecursiveMode::NonRecursive)
        .map_err(err)?;
    // There from the start, so that the first scheme saved in it is noticed.
    let schemes = folder.join(crate::schemes::FOLDER);
    if fs::create_dir_all(&schemes).is_ok() {
        let _ = watcher.watch(&schemes, RecursiveMode::NonRecursive);
    }
    // A linked file changes in its own folder.
    for real in targets.iter().filter_map(|t| t.parent()) {
        if real != folder {
            let _ = watcher.watch(real, RecursiveMode::NonRecursive);
        }
    }
    *state.0.lock().unwrap() = Some(watcher);
    Ok(())
}
