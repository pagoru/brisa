//! The plugins that people write (`plugins/` beside `settings.json`) and install (the data folder):
//! their files, their data, and the address their code is served from. The UI runs them
//! (app/client/plugins/host). See docs/plugins/host.md.

pub mod build;
pub mod files;
pub mod market;
pub mod net;
pub mod run;
pub mod wasm;

use notify::{RecommendedWatcher, RecursiveMode, Watcher as _};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet, VecDeque},
    fs,
    path::{Component, Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager, State, http};

type Result<T> = std::result::Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub const FOLDER: &str = "plugins";
/// Longer files are no source.
const LONGEST: u64 = 2_000_000;
/// What a plugin's code is made of.
const CODE: [&str; 11] = ["ts", "tsx", "js", "jsx", "mjs", "css", "json", "md", "svg", "rs", "toml"];
/// Folders with what others wrote, or what was built.
const SKIPPED: [&str; 4] = ["node_modules", "target", "dist", "vendor"];

/// The plugins that the user writes.
pub fn mine() -> Result<PathBuf> {
    Ok(crate::settings::folder()?.join(FOLDER))
}

/// The plugins that came from a repository.
pub fn installed(app: &AppHandle) -> Result<PathBuf> {
    Ok(app.path().app_data_dir().map_err(err)?.join(FOLDER))
}

/// The name of a plugin, as docs/plugins/manifest.md has it.
pub fn valid_id(id: &str) -> bool {
    let small = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit();
    id.len() <= 60 && id.starts_with(small) && id.chars().all(|c| small(c) || c == '-')
}

fn id(id: &str) -> Result<&str> {
    if valid_id(id) { Ok(id) } else { Err(format!("“{id}” is not a name for a plugin: use small letters, digits and -")) }
}

/// `path` inside `folder`, which it cannot leave.
pub fn inside(folder: &Path, path: &str) -> Result<PathBuf> {
    let path = Path::new(path);
    let plain = path.components().all(|part| matches!(part, Component::Normal(_)));
    if plain && path.components().next().is_some() { Ok(folder.join(path)) } else { Err(format!("{} is outside the plugin", path.display())) }
}

#[derive(Serialize)]
pub struct Folder {
    id: String,
    /// By path in the folder, with `/`.
    files: BTreeMap<String, String>,
    /// Where an installed one came from.
    from: Option<serde_json::Value>,
}

fn read_into(files: &mut BTreeMap<String, String>, folder: &Path, at: &str) {
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let Ok(name) = entry.file_name().into_string() else { continue };
        // Links are followed, as a plugin can be a clone somewhere else.
        let Ok(about) = fs::metadata(entry.path()) else { continue };
        if name.starts_with('.') {
            continue;
        }
        if about.is_dir() {
            if !SKIPPED.contains(&&*name) && at.matches('/').count() < 8 {
                read_into(files, &entry.path(), &format!("{at}{name}/"));
            }
        } else if about.len() <= LONGEST
            && Path::new(&name).extension().is_some_and(|e| CODE.iter().any(|code| e == *code))
            && let Ok(text) = fs::read_to_string(entry.path())
        {
            files.insert(format!("{at}{name}"), text);
        }
    }
}

fn read(folder: &Path) -> Vec<Folder> {
    let mut all: Vec<_> = fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let id = entry.file_name().into_string().ok()?;
            if !valid_id(&id) || !entry.path().join("plugin.json").is_file() {
                return None;
            }
            let mut files = BTreeMap::new();
            read_into(&mut files, &entry.path(), "");
            let from = fs::read_to_string(entry.path().join(market::FROM)).ok().and_then(|text| serde_json::from_str(&text).ok());
            Some(Folder { id, files, from })
        })
        .collect();
    all.sort_by(|a, b| a.id.cmp(&b.id));
    all
}

#[derive(Serialize)]
pub struct Plugins {
    /// The user's folder, also while it does not exist.
    path: String,
    installed_path: String,
    mine: Vec<Folder>,
    installed: Vec<Folder>,
}

#[tauri::command]
pub async fn plugins_read(app: AppHandle) -> Result<Plugins> {
    let (mine, installed) = (mine()?, installed(&app)?);
    // `brisa --no-plugins`, for when one of them breaks the window.
    let none = std::env::args().any(|arg| arg == "--no-plugins");
    let read = |folder: &Path| if none { Vec::new() } else { read(folder) };
    Ok(Plugins {
        path: mine.to_string_lossy().into_owned(),
        installed_path: installed.to_string_lossy().into_owned(),
        mine: read(&mine),
        installed: read(&installed),
    })
}

/// Writes files into the user's plugins folder. `create` refuses when the first folder of a path is there.
#[tauri::command]
pub async fn plugins_write(files: BTreeMap<String, String>, create: bool) -> Result<()> {
    write_all(&mine()?, &files, create)
}

fn write_all(folder: &Path, files: &BTreeMap<String, String>, create: bool) -> Result<()> {
    let paths = files.keys().map(|path| inside(folder, path)).collect::<Result<Vec<_>>>()?;
    if create {
        for name in files.keys().filter_map(|path| path.split('/').next()) {
            if folder.join(name).exists() {
                return Err(format!("There is a plugin called {name}"));
            }
        }
    }
    for (path, text) in paths.iter().zip(files.values()) {
        // Unchanged files are left alone, so nothing starts again for them.
        if fs::read_to_string(path).is_ok_and(|now| now == *text) {
            continue;
        }
        fs::create_dir_all(path.parent().unwrap()).map_err(err)?;
        fs::write(path, text).map_err(|e| format!("{}: {e}", path.display()))?;
    }
    Ok(())
}

/// Takes a plugin away: the user's own one goes to the trash, an installed one can be installed again.
#[tauri::command]
pub async fn plugin_remove(app: AppHandle, name: String, own: bool) -> Result<()> {
    let name = id(&name)?;
    if own {
        return crate::files::to_trash(&mine()?.join(name));
    }
    let folder = installed(&app)?.join(name);
    if folder.exists() { fs::remove_dir_all(folder).map_err(err) } else { Ok(()) }
}

#[derive(Default)]
pub struct Watcher(Mutex<Option<RecommendedWatcher>>);

/// Emits `plugins-changed` when a file of a plugin changes.
#[tauri::command(async)]
pub fn plugins_watch(app: AppHandle, state: State<Watcher>) -> Result<()> {
    let folders = [mine()?, installed(&app)?];
    let roots = folders.clone();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        let Ok(event) = event else { return };
        // What cargo, packages and Brisa itself write is no change of the plugin.
        let ours = |path: &PathBuf| {
            let rest = roots.iter().find_map(|root| path.strip_prefix(root).ok()).unwrap_or(path);
            !rest.components().any(|part| part.as_os_str().to_str().is_some_and(|name| SKIPPED.contains(&name) || name.starts_with('.')))
        };
        if !event.kind.is_access() && event.paths.iter().any(ours) {
            let _ = app.emit("plugins-changed", ());
        }
    })
    .map_err(err)?;
    for folder in &folders {
        fs::create_dir_all(folder).map_err(err)?;
        watcher.watch(folder, RecursiveMode::Recursive).map_err(err)?;
    }
    *state.0.lock().unwrap() = Some(watcher);
    Ok(())
}

pub const SCHEME: &str = "brisa-plugin";
/// The newest code of the plugins. The window keeps what it has loaded, so old ones can go.
static SERVED: Mutex<VecDeque<(String, String)>> = Mutex::new(VecDeque::new());
const KEPT: usize = 60;

/// Gives the address of a module with this code. The window's rules allow scripts from there and from
/// Brisa itself, so nothing else can turn text into code.
#[tauri::command]
pub async fn plugin_code(name: String, code: String) -> Result<String> {
    let hash: String = Sha256::digest(&code).iter().take(12).map(|byte| format!("{byte:02x}")).collect();
    let path = format!("{}/{hash}.js", id(&name)?);
    let mut served = SERVED.lock().unwrap();
    if !served.iter().any(|(other, _)| *other == path) {
        served.push_back((path.clone(), code));
        if served.len() > KEPT {
            served.pop_front();
        }
    }
    Ok(if cfg!(windows) { format!("http://{SCHEME}.localhost/{path}") } else { format!("{SCHEME}://localhost/{path}") })
}

pub fn serve(request: &http::Request<Vec<u8>>) -> http::Response<Vec<u8>> {
    let path = request.uri().path().trim_start_matches('/');
    let code = SERVED.lock().unwrap().iter().find(|(other, _)| other == path).map(|(_, code)| code.clone());
    http::Response::builder()
        .status(if code.is_some() { 200 } else { 404 })
        .header("Content-Type", "text/javascript; charset=utf-8")
        // Modules from another address need it.
        .header("Access-Control-Allow-Origin", "*")
        .body(code.unwrap_or_default().into_bytes())
        .unwrap()
}

/// What a plugin keeps: `everywhere`, or the name that the UI gives to a project.
fn data(app: &AppHandle, plugin: &str, name: &str) -> Result<PathBuf> {
    let plain = !name.is_empty() && name.len() <= 200 && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if !plain {
        return Err(format!("“{name}” is not a name for data"));
    }
    Ok(app.path().app_data_dir().map_err(err)?.join("plugin-data").join(id(plugin)?).join(format!("{name}.json")))
}

#[tauri::command]
pub async fn plugin_data_read(app: AppHandle, plugin: String, name: String) -> Result<Option<String>> {
    match fs::read_to_string(data(&app, &plugin, &name)?) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(err(e)),
    }
}

/// What a window changed of the data of a plugin.
#[derive(Clone, Deserialize, Serialize)]
pub struct Change {
    set: serde_json::Map<String, serde_json::Value>,
    remove: Vec<String>,
}
#[derive(Clone, Serialize)]
struct Changed<'a> {
    plugin: &'a str,
    name: &'a str,
    from: &'a str,
    #[serde(flatten)]
    change: &'a Change,
}
/// One change at a time, as each reads the file first.
static CHANGING: Mutex<()> = Mutex::new(());

/// The other windows may have changed the rest of the file, so only what changed is taken.
fn change_file(path: &Path, change: &Change) -> Result<()> {
    let _one = CHANGING.lock().unwrap_or_else(|e| e.into_inner());
    let mut all: serde_json::Map<String, serde_json::Value> = match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text).unwrap_or_default(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Default::default(),
        Err(e) => return Err(err(e)),
    };
    for key in &change.remove {
        all.remove(key);
    }
    all.extend(change.set.clone());
    fs::create_dir_all(path.parent().unwrap()).map_err(err)?;
    let temporary = path.with_extension(format!("{}.tmp", std::process::id()));
    fs::write(&temporary, serde_json::to_string(&all).map_err(err)?).map_err(err)?;
    fs::rename(&temporary, path).map_err(err)
}

#[tauri::command]
pub async fn plugin_data_change(app: AppHandle, plugin: String, name: String, change: Change, from: String) -> Result<()> {
    change_file(&data(&app, &plugin, &name)?, &change)?;
    let _ = app.emit("plugin-data-changed", Changed { plugin: &plugin, name: &name, from: &from, change: &change });
    Ok(())
}

const SECRETS: &str = "dev.pagoru.brisa.plugins";
/// The names of the secrets of each plugin, as a keychain does not tell them.
const NAMES: &str = "plugin-secrets.json";
static NAMING: Mutex<()> = Mutex::new(());

/// Changes the names that are known of a plugin, and gives those of before.
fn names(app: &AppHandle, plugin: &str, change: impl FnOnce(&mut BTreeSet<String>)) -> Result<BTreeSet<String>> {
    let _one = NAMING.lock().unwrap_or_else(|e| e.into_inner());
    let path = app.path().app_data_dir().map_err(err)?.join(NAMES);
    let mut all: BTreeMap<String, BTreeSet<String>> = fs::read_to_string(&path).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default();
    let mine = all.entry(plugin.to_owned()).or_default();
    let before = mine.clone();
    change(mine);
    if *mine != before {
        fs::create_dir_all(path.parent().unwrap()).map_err(err)?;
        crate::files::write_synced(&path, &serde_json::to_string(&all).map_err(err)?).map_err(err)?;
    }
    Ok(before)
}

/// Deletes the secrets of a plugin that is gone, and puts what it kept in the trash.
#[tauri::command]
pub async fn plugin_forget(app: AppHandle, name: String) -> Result<()> {
    let plugin = id(&name)?;
    for one in names(&app, plugin, BTreeSet::clear)? {
        if let Err(e) = secret(plugin, &one)?.delete_credential()
            && !matches!(e, keyring::Error::NoEntry)
        {
            names(&app, plugin, |all| _ = all.insert(one.clone()))?;
            return Err(format!("The keychain did not let go of {one}"));
        }
    }
    let kept = app.path().app_data_dir().map_err(err)?.join("plugin-data").join(plugin);
    if kept.exists() { crate::files::to_trash(&kept) } else { Ok(()) }
}

fn secret(plugin: &str, name: &str) -> Result<keyring::Entry> {
    keyring::Entry::new(SECRETS, &format!("{} {name}", id(plugin)?)).map_err(|_| "The system's keychain is not available".into())
}

/// From the system's keychain.
#[tauri::command]
pub async fn plugin_secret_read(plugin: String, name: String) -> Result<Option<String>> {
    match secret(&plugin, &name)?.get_password() {
        Ok(text) => Ok(Some(text)),
        Err(keyring::Error::NoEntry) => Ok(None),
        // Not its text, which could have the secret.
        Err(_) => Err(format!("The keychain did not give {name}")),
    }
}

/// Without a value, forgets it.
#[tauri::command]
pub async fn plugin_secret_write(app: AppHandle, plugin: String, name: String, value: Option<String>) -> Result<()> {
    let entry = secret(&plugin, &name)?;
    names(&app, &plugin, |all| _ = if value.is_some() { all.insert(name.clone()) } else { all.remove(&name) })?;
    let done = match value {
        Some(value) => entry.set_password(&value),
        None => entry.delete_credential(),
    };
    match done {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err(format!("The keychain did not take {name}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_plain() {
        for good in ["bookmarks", "big-files", "s3", "1password"] {
            assert!(valid_id(good), "{good}");
        }
        for bad in ["", "-a", "A", "a_b", "a/b", "..", "a.b", "ñ"] {
            assert!(!valid_id(bad), "{bad}");
        }
    }

    #[test]
    fn nothing_leaves_its_folder() {
        let folder = Path::new("/p");
        assert_eq!(inside(folder, "a/b.ts").unwrap(), Path::new("/p/a/b.ts"));
        for bad in ["", "../a", "a/../../b", "/etc/passwd", "./../a"] {
            assert!(inside(folder, bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn reads_the_code_and_only_that() {
        let folder = std::env::temp_dir().join(format!("brisa-plugins-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        let files = [("a/plugin.json", "{}"), ("a/src/main.tsx", "code"), ("a/node_modules/x/index.js", "no"), ("a/picture.png", "no"), ("b/readme.md", "no plugin")];
        let files = files.map(|(path, text)| (path.to_owned(), text.to_owned())).into();
        write_all(&folder, &files, true).unwrap();
        let found = read(&folder);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].files.keys().collect::<Vec<_>>(), ["plugin.json", "src/main.tsx"]);
        assert!(write_all(&folder, &files, true).is_err());
        assert!(write_all(&folder, &files, false).is_ok());
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn two_windows_keep_the_changes_of_both() {
        let path = std::env::temp_dir().join(format!("brisa-plugin-data-{}", std::process::id())).join("everywhere.json");
        let change = |set: serde_json::Value, remove: &[&str]| Change { set: set.as_object().unwrap().clone(), remove: remove.iter().map(|it| it.to_string()).collect() };
        std::thread::scope(|all| {
            for window in 0..8 {
                let path = &path;
                all.spawn(move || {
                    for at in 0..20 {
                        change_file(path, &change(serde_json::json!({ format!("{window} {at}"): at, "last": null }), &[])).unwrap();
                    }
                });
            }
        });
        change_file(&path, &change(serde_json::json!({}), &["0 0"])).unwrap();
        let all: serde_json::Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!((all.as_object().unwrap().len(), all["7 19"].as_u64(), all.get("last")), (160, Some(19), Some(&serde_json::Value::Null)));
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn serves_what_it_was_given() {
        let url = tauri::async_runtime::block_on(plugin_code("a".into(), "export default 1".into())).unwrap();
        let ask = |url: &str| serve(&http::Request::builder().uri(url).body(Vec::new()).unwrap());
        assert_eq!(ask(&url).body(), b"export default 1");
        assert_eq!(ask("brisa-plugin://localhost/a/other.js").status(), 404);
    }
}
