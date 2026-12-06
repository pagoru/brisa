//! Temporary projects: real folders (Deno needs real paths) that disappear with the app.
//! Each run keeps its own under `<cache>/brisa-temp/<session>/` and holds a lock next to it,
//! so a later run can delete what a crash left behind without touching a live window.
use std::{
    fs::{self, File},
    io,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};

type Result<T> = std::result::Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

struct Session {
    dir: PathBuf,
    _lock: File,
    count: u32,
}

#[derive(Default)]
pub struct Temp {
    session: Mutex<Option<Session>>,
    /// The project made for `brisa --temp`, so a UI reload gets the same one.
    launched: OnceLock<String>,
}

const STARTER: [(&str, &str); 2] = [
    (
        "main.ts",
        "console.log(\"Hello from a temporary project\");\n",
    ),
    (
        "deno.json",
        "{\n  \"tasks\": {\n    \"start\": \"deno run main.ts\"\n  }\n}\n",
    ),
];

fn base(app: &AppHandle) -> Result<PathBuf> {
    Ok(app.path().app_cache_dir().map_err(err)?.join("brisa-temp"))
}

fn start(app: &AppHandle) -> Result<Session> {
    let base = base(app)?;
    fs::create_dir_all(&base).map_err(err)?;
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(err)?
        .as_millis();
    let name = format!("{}-{time}", std::process::id());
    let lock = File::create(base.join(format!("{name}.lock"))).map_err(err)?;
    lock.try_lock().map_err(err)?;
    let dir = base.join(name);
    fs::create_dir(&dir).map_err(err)?;
    Ok(Session {
        dir,
        _lock: lock,
        count: 0,
    })
}

fn create(app: &AppHandle, temp: &Temp) -> Result<String> {
    let mut guard = temp.session.lock().unwrap();
    if guard.is_none() {
        *guard = Some(start(app)?);
    }
    let session = guard.as_mut().unwrap();
    session.count += 1;
    let root = session.dir.join(match session.count {
        1 => "temp".into(),
        n => format!("temp-{n}"),
    });
    fs::create_dir(&root).map_err(err)?;
    for (name, content) in STARTER {
        fs::write(root.join(name), content).map_err(err)?;
    }
    Ok(root.to_string_lossy().into_owned())
}

/// The project for `brisa --temp`.
pub fn launched(app: &AppHandle) -> Option<String> {
    let temp = app.state::<Temp>();
    if temp.launched.get().is_none() {
        let _ = temp.launched.set(create(app, &temp).ok()?);
    }
    temp.launched.get().cloned()
}

/// Only a project made by this run may be deleted or moved.
fn owned<'a>(temp: &Temp, root: &'a str) -> Result<&'a Path> {
    let root = Path::new(root);
    let session = temp.session.lock().unwrap();
    let inside = session
        .as_ref()
        .is_some_and(|s| root.parent() == Some(s.dir.as_path()) && root.file_name().is_some());
    if inside {
        Ok(root)
    } else {
        Err("Not a temporary project of this window".into())
    }
}

#[tauri::command]
pub async fn temp_create(app: AppHandle, temp: State<'_, Temp>) -> Result<String> {
    create(&app, &temp)
}

#[tauri::command]
pub async fn temp_discard(root: String, temp: State<'_, Temp>) -> Result<()> {
    fs::remove_dir_all(owned(&temp, &root)?).map_err(err)
}

/// Moves a temporary project to `dest`, which must be new or an empty folder.
#[tauri::command]
pub async fn temp_save(root: String, dest: String, temp: State<'_, Temp>) -> Result<()> {
    move_project(owned(&temp, &root)?, Path::new(&dest))
}

fn move_project(from: &Path, to: &Path) -> Result<()> {
    if to.exists() && fs::read_dir(to).map_err(err)?.next().is_some() {
        return Err("That folder already has files in it".into());
    }
    if fs::rename(from, to).is_ok() {
        return Ok(());
    }
    // Another disk: copy, and delete the original only once everything arrived.
    copy(from, to).map_err(err)?;
    fs::remove_dir_all(from).map_err(err)
}

fn copy(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        let kind = entry.file_type()?;
        if kind.is_dir() {
            copy(&entry.path(), &target)?;
        } else if kind.is_symlink() {
            #[cfg(unix)]
            std::os::unix::fs::symlink(fs::read_link(entry.path())?, target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

/// Deletes what earlier runs left behind (a crash, a forced quit).
pub fn sweep(app: &AppHandle) {
    let Ok(base) = base(app) else { return };
    for entry in fs::read_dir(base).into_iter().flatten().flatten() {
        let lock = entry.path();
        if lock.extension().is_none_or(|e| e != "lock") {
            continue;
        }
        // A running window still holds its lock.
        if File::open(&lock).is_ok_and(|f| f.try_lock().is_ok()) {
            let _ = fs::remove_dir_all(lock.with_extension(""));
            let _ = fs::remove_file(lock);
        }
    }
}

/// Deletes this run's temporary projects when the app quits.
pub fn clear(app: &AppHandle) {
    if let Some(session) = app.state::<Temp>().session.lock().unwrap().take() {
        let _ = fs::remove_dir_all(&session.dir);
        let _ = fs::remove_file(session.dir.with_extension("lock"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_into_new_folder_only() {
        let base = std::env::temp_dir().join(format!("brisa-test-{}", std::process::id()));
        let (from, taken, to) = (base.join("temp"), base.join("taken"), base.join("saved"));
        fs::create_dir_all(from.join("lib")).unwrap();
        fs::write(from.join("lib/a.ts"), "a").unwrap();
        fs::create_dir_all(&taken).unwrap();
        fs::write(taken.join("keep"), "keep").unwrap();

        assert!(move_project(&from, &taken).is_err());
        move_project(&from, &to).unwrap();
        assert!(!from.exists());
        assert_eq!(fs::read_to_string(to.join("lib/a.ts")).unwrap(), "a");
        fs::remove_dir_all(base).unwrap();
    }
}
