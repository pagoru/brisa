//! What Brisa keeps on this disk, for Settings > Storage: how big each part is, and deleting it.
//! See docs/storage.md for where everything is.

use crate::{chrome, language_install, languages, registry, temp, toolchain, update};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager, State};

type Result<T> = std::result::Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(serde::Serialize, Default, Debug, PartialEq)]
pub struct Item {
    /// `search`, `problems` and so on, `server:<name>` or `runtime:<tool>/<version>`.
    id: String,
    path: String,
    size: u64,
    /// Of `size`, what clearing leaves because it is in use.
    kept: u64,
    /// Scratch projects open in a window.
    open: usize,
    /// Projects whose `brisa.json` pins this runtime.
    pinned: Vec<String>,
    /// Brisa runs this copy when a project pins none.
    used: bool,
    /// Cannot be cleared now: an update is being built.
    busy: bool,
}

/// The bytes of a file, or of everything in a folder. Links are not followed, a file with several names
/// (as in Cargo's `target`) counts once, and what is missing counts as 0.
pub fn size_of(path: &Path) -> u64 {
    fn walk(path: &Path, seen: &mut HashSet<(u64, u64)>) -> u64 {
        let Ok(meta) = fs::symlink_metadata(path) else {
            return 0;
        };
        if meta.is_dir() {
            return fs::read_dir(path)
                .into_iter()
                .flatten()
                .flatten()
                .map(|e| walk(&e.path(), seen))
                .sum();
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            if meta.nlink() > 1 && !seen.insert((meta.dev(), meta.ino())) {
                return 0;
            }
        }
        meta.len()
    }
    walk(path, &mut HashSet::new())
}

/// Deletes a file or a folder. One that is not there is fine.
fn remove(path: &Path) -> Result<()> {
    let done = if path.is_dir() && !path.is_symlink() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    };
    match done {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            Err(format!("Could not delete {}: {e}", path.display()))
        }
        _ => Ok(()),
    }
}

fn item(id: &str, paths: &[PathBuf]) -> Item {
    Item {
        id: id.into(),
        path: paths.iter().map(|p| short(p)).collect::<Vec<_>>().join(", "),
        size: paths.iter().map(|p| size_of(p)).sum(),
        ..Item::default()
    }
}

/// With `~` for the home folder, as it is shown.
fn short(path: &Path) -> String {
    std::env::var_os("HOME")
        .and_then(|home| Some(Path::new("~").join(path.strip_prefix(home).ok()?)))
        .unwrap_or_else(|| path.to_owned())
        .display()
        .to_string()
}

/// The import maps of `types.rs`, one per TypeScript version.
fn import_maps(folder: &Path) -> Vec<PathBuf> {
    fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| {
            let name = e.file_name();
            let name = name.to_string_lossy();
            name.starts_with("typescript-") && name.ends_with(".json")
        })
        .map(|e| e.path())
        .collect()
}

/// Every downloaded version, as `<tool>/<version>` and its folder.
fn runtimes(cache: &Path) -> Vec<(String, PathBuf)> {
    toolchain::Tool::ALL
        .iter()
        .flat_map(|tool| {
            fs::read_dir(cache.join(tool.key()))
                .into_iter()
                .flatten()
                .flatten()
                .filter_map(|e| {
                    let version = e.file_name().into_string().ok()?;
                    toolchain::exact(&version)
                        .then(|| (format!("{}/{version}", tool.key()), e.path()))
                })
                .collect::<Vec<_>>()
        })
        .collect()
}

/// The names of the `projects` that pin `runtime` (`<tool>/<version>`).
fn pinned_by(runtime: &str, pins: &[(String, Vec<String>)]) -> Vec<String> {
    pins.iter()
        .filter(|(_, of)| of.iter().any(|p| p == runtime))
        .map(|(name, _)| name.clone())
        .collect()
}

fn pins_of(projects: &[String]) -> Vec<(String, Vec<String>)> {
    let mut seen = HashSet::new();
    projects
        .iter()
        .map(Path::new)
        .filter(|dir| seen.insert(*dir) && dir.is_dir())
        .filter_map(|dir| {
            let name = dir.file_name()?.to_string_lossy().into_owned();
            let pins = toolchain::pins(dir).ok()?;
            let pins = pins
                .iter()
                .map(|p| format!("{}/{}", p.tool.key(), p.version))
                .collect();
            Some((name, pins))
        })
        .collect()
}

/// Whether the program Brisa finds under `name` is the one in `folder`.
fn uses(name: &str, folder: &Path) -> bool {
    languages::find(name).is_some_and(|file| file.starts_with(folder))
}

struct Places {
    cache: PathBuf,
    data: PathBuf,
}

fn places(app: &AppHandle) -> Result<Places> {
    Ok(Places {
        cache: app.path().app_cache_dir().map_err(err)?,
        data: app.path().app_data_dir().map_err(err)?,
    })
}

fn usage(places: &Places, root: &str, projects: &[String]) -> Vec<Item> {
    let Places { cache, data } = places;
    let project = Path::new(root).join(".brisa");
    let scratch = cache.join(temp::FOLDER);
    let held = temp::held(&scratch);
    let mut all = vec![
        item("search", &[cache.join("registry/cache.json")]),
        item("std", &[cache.join("registry/std-index.json")]),
        item("problems", &[data.join("problems-cache")]),
        Item {
            path: short(&cache.join("typescript-*.json")),
            size: import_maps(cache).iter().map(|f| size_of(f)).sum(),
            ..item("maps", &[])
        },
        Item {
            kept: held.iter().map(|dir| size_of(dir)).sum(),
            open: held.iter().map(|dir| fs::read_dir(dir).map_or(0, Iterator::count)).sum(),
            ..item("scratch", &[scratch])
        },
        Item {
            busy: update::building(),
            ..item("updates", &update::builds())
        },
        item("http", &[project.join("http")]),
        item("runs", &[project.join("workflow-runs.json")]),
        item("chrome", &[data.join("chrome"), data.join(chrome::STORE)]),
    ];
    for name in language_install::SERVERS {
        let folder = toolchain::tools().join(name);
        if folder.is_dir() {
            all.push(Item {
                used: uses(name, &folder),
                ..item(&format!("server:{name}"), &[folder])
            });
        }
    }
    let pins = pins_of(projects);
    for (name, folder) in runtimes(&toolchain::cache()) {
        let tool = name.split('/').next().unwrap_or_default();
        all.push(Item {
            pinned: pinned_by(&name, &pins),
            used: uses(tool, &folder),
            ..item(&format!("runtime:{name}"), &[folder])
        });
    }
    all
}

/// The size of everything Brisa keeps. `root` is the open project, `projects` the ones whose pins count.
#[tauri::command]
pub async fn storage_usage(app: AppHandle, root: String, projects: Vec<String>) -> Result<Vec<Item>> {
    let places = places(&app)?;
    crate::git::run::blocking(move || Ok(usage(&places, &root, &projects))).await
}

/// The folder an id of a download stands for. Only names Brisa made itself pass.
fn download(id: &str) -> Option<PathBuf> {
    if let Some(name) = id.strip_prefix("server:") {
        return language_install::SERVERS
            .contains(&name)
            .then(|| toolchain::tools().join(name));
    }
    let (tool, version) = id.strip_prefix("runtime:")?.split_once('/')?;
    let known = toolchain::Tool::ALL.iter().any(|t| t.key() == tool);
    (known && toolchain::exact(version)).then(|| toolchain::cache().join(tool).join(version))
}

/// Deletes one item. The problems, HTTP responses, workflow runs and preview data have commands of their own,
/// since the window also holds them in memory.
#[tauri::command]
pub async fn storage_clear(app: AppHandle, registry: State<'_, registry::Cache>, id: String) -> Result<()> {
    match id.as_str() {
        "search" => {
            registry::clear_searches(&app, &registry);
            return Ok(());
        }
        "std" => return registry::clear_index(&app, &registry),
        _ => {}
    }
    let cache = places(&app)?.cache;
    crate::git::run::blocking(move || match id.as_str() {
        "maps" => import_maps(&cache).iter().try_for_each(|f| remove(f)),
        "scratch" => {
            temp::sweep_in(&cache.join(temp::FOLDER));
            Ok(())
        }
        "updates" => {
            let _lock = update::lock()?;
            update::builds().iter().try_for_each(|dir| remove(dir))
        }
        id => {
            let folder = download(id).ok_or_else(|| format!("\"{id}\" cannot be cleared"))?;
            let _guard = language_install::idle()?;
            remove(&folder)
        }
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("brisa-storage-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write(file: PathBuf, bytes: usize) {
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, vec![b'x'; bytes]).unwrap();
    }

    #[test]
    fn adds_up_folders_and_counts_what_is_missing_as_nothing() {
        let dir = folder("size");
        write(dir.join("a"), 10);
        write(dir.join("deep/er/b"), 5);
        assert_eq!(size_of(&dir), 15);
        assert_eq!(size_of(&dir.join("a")), 10);
        assert_eq!(size_of(&dir.join("nothing")), 0);
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink("/", dir.join("everything")).unwrap();
            fs::hard_link(dir.join("a"), dir.join("again")).unwrap();
            // The link's own few bytes, and nothing behind it.
            assert_eq!(size_of(&dir), 16);
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn measures_each_cache() {
        let dir = folder("usage");
        let places = Places { cache: dir.join("cache"), data: dir.join("data") };
        write(places.cache.join("registry/cache.json"), 1);
        write(places.cache.join("registry/std-index.json"), 2);
        write(places.cache.join("typescript-5.9.3.json"), 3);
        write(places.cache.join("other.json"), 100);
        write(places.data.join("problems-cache/a.json"), 4);
        write(places.data.join("chrome/Default/Cookies"), 5);
        write(places.data.join(chrome::STORE), 6);
        write(dir.join("project/.brisa/http/1.body"), 7);
        write(dir.join("project/.brisa/workflow-runs.json"), 8);
        write(dir.join("project/.brisa/workspace.json"), 100);
        write(places.cache.join("brisa-temp/1-1/temp/main.ts"), 9);
        let all = usage(&places, dir.join("project").to_str().unwrap(), &[]);
        let size = |id: &str| all.iter().find(|i| i.id == id).unwrap().size;
        let sizes = ["search", "std", "maps", "problems", "chrome", "http", "runs", "scratch"].map(size);
        assert_eq!(sizes, [1, 2, 3, 4, 11, 7, 8, 9]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn deletes_import_maps_and_nothing_beside_them() {
        let dir = folder("maps");
        write(dir.join("typescript-5.9.3.json"), 3);
        write(dir.join("registry/cache.json"), 3);
        import_maps(&dir).iter().for_each(|f| remove(f).unwrap());
        assert!(!dir.join("typescript-5.9.3.json").exists());
        assert!(dir.join("registry/cache.json").exists());
        remove(&dir.join("registry")).unwrap();
        remove(&dir.join("registry")).unwrap();
        assert_eq!(size_of(&dir), 0);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn lists_versions_and_who_pins_them() {
        let dir = folder("runtimes");
        write(dir.join("deno/2.9.6/bin/deno"), 3);
        write(dir.join("deno/.staging/bin/deno"), 3);
        write(dir.join("other/1.0.0/x"), 3);
        let found: Vec<_> = runtimes(&dir).into_iter().map(|(name, _)| name).collect();
        assert_eq!(found, ["deno/2.9.6"]);

        let project = dir.join("demo");
        write(project.join(".git/HEAD"), 1);
        fs::write(project.join("brisa.json"), r#"{ "toolchain": { "deno": "2.9.6" } }"#).unwrap();
        let project = project.to_string_lossy().into_owned();
        let pins = pins_of(&[project.clone(), project, "/nowhere/at/all".into()]);
        assert_eq!(pinned_by("deno/2.9.6", &pins), ["demo"]);
        assert!(pinned_by("deno/2.9.1", &pins).is_empty());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn only_known_downloads_can_be_named() {
        assert!(download("server:rust-analyzer").is_some());
        assert!(download("runtime:deno/2.9.6").is_some());
        for id in ["server:..", "server:", "runtime:deno/..", "runtime:../2.9.6", "runtime:deno", "chrome", ""] {
            assert_eq!(download(id), None, "{id}");
        }
    }
}
