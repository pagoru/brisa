//! Edits that are not in the project's folder yet. The editor hands them over after each pause; they stay
//! in memory, with a copy in the app data folder in case Brisa never gets to write them. Quitting writes
//! them. After a crash the next start offers the copies. See docs/recovery.md.

use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::Manager;

/// Copies nobody asked about are deleted after this long.
const KEPT: Duration = Duration::from_secs(30 * 24 * 3600);

/// FNV-1a: the same in every version, unlike the standard hasher.
pub fn hash(text: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in text.bytes() {
        hash = (hash ^ byte as u64).wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(serde::Serialize, serde::Deserialize)]
struct Copy {
    root: String,
    path: String,
    /// Fingerprint of the text on disk the edits were made on.
    base: String,
    text: String,
    at: u64,
}

#[derive(serde::Serialize)]
pub struct Found {
    path: String,
    text: String,
    at: u64,
    disk: Option<String>,
    changed: bool,
}

/// The copies of one running Brisa. Its folder holds a locked file, and the system lets go of the lock
/// however the process ends: that tells the copies of a crash from those of another open window.
struct Session {
    dir: PathBuf,
    _lock: fs::File,
}

#[derive(Default)]
pub struct Recovery {
    held: Mutex<HashMap<String, Copy>>,
    session: Mutex<Option<Session>>,
}

fn private(dir: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

impl Session {
    fn start(base: &Path) -> std::io::Result<Self> {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
        let dir = base.join(format!("{}-{now}", std::process::id()));
        private(base)?;
        private(&dir)?;
        let lock = fs::File::create(dir.join("lock"))?;
        lock.lock()?;
        Ok(Self { dir, _lock: lock })
    }
}

fn file(dir: &Path, path: &str) -> PathBuf {
    dir.join(format!("{}.json", hash(path)))
}

/// Down to the disk itself, and by way of another name: a power cut leaves the old copy or the new one.
fn store(dir: &Path, copy: &Copy) -> Result<(), String> {
    let to = file(dir, &copy.path);
    let temp = to.with_extension("tmp");
    let mut out = fs::File::create(&temp).map_err(err)?;
    out.write_all(&serde_json::to_vec(copy).map_err(err)?).map_err(err)?;
    out.sync_all().map_err(err)?;
    fs::rename(temp, to).map_err(err)
}

/// Whether nobody holds the lock. A window that looks at the same moment, or a program being started,
/// can hold it for an instant, so a refusal is checked again.
fn abandoned(dir: &Path) -> bool {
    let Ok(lock) = fs::File::open(dir.join("lock")) else { return false };
    (0..4).any(|turn| {
        if turn > 0 {
            std::thread::sleep(Duration::from_millis(25));
        }
        lock.try_lock().is_ok()
    })
}

/// The folders of Brisas that are gone.
fn dead(base: &Path) -> Vec<PathBuf> {
    fs::read_dir(base)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|dir| abandoned(dir))
        .collect()
}

fn copies(dir: &Path) -> Vec<Copy> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "json"))
        .filter_map(|e| serde_json::from_slice(&fs::read(e.path()).ok()?).ok())
        .collect()
}

/// Removes a folder without copies, or with only old ones.
fn tidy(dir: &Path) {
    let left = copies(dir);
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    if left.iter().all(|c| Duration::from_millis(c.at) + KEPT < now) {
        let _ = fs::remove_dir_all(dir);
    }
}

/// The copies of `root` that differ from the disk, the newest one of each file.
fn list(base: &Path, own: Option<&Path>, root: &str) -> Vec<Found> {
    let mut newest: HashMap<String, Copy> = HashMap::new();
    let gone = dead(base);
    for dir in gone.iter().map(PathBuf::as_path).chain(own) {
        for copy in copies(dir).into_iter().filter(|c| c.root == root) {
            if newest.get(&copy.path).is_none_or(|other| other.at < copy.at) {
                newest.insert(copy.path.clone(), copy);
            }
        }
    }
    gone.iter().for_each(|dir| tidy(dir));
    let mut found: Vec<Found> = newest
        .into_values()
        .filter_map(|copy| {
            let disk = fs::read_to_string(&copy.path).ok();
            // It got there after all.
            if disk.as_ref() == Some(&copy.text) {
                return None;
            }
            let changed = disk.as_ref().is_none_or(|disk| hash(disk) != copy.base);
            Some(Found { path: copy.path, text: copy.text, at: copy.at, disk, changed })
        })
        .collect();
    found.sort_by(|a, b| a.path.cmp(&b.path));
    found
}

fn folder(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(err)?.join("recovery"))
}

impl Recovery {
    fn dir(&self, base: &Path) -> Result<PathBuf, String> {
        let mut session = self.session.lock().unwrap();
        if session.is_none() {
            *session = Some(Session::start(base).map_err(err)?);
        }
        Ok(session.as_ref().unwrap().dir.clone())
    }

    fn own(&self) -> Option<PathBuf> {
        self.session.lock().unwrap().as_ref().map(|s| s.dir.clone())
    }

    fn hold(&self, base: &Path, copy: Copy, to_disk: bool) -> Result<(), String> {
        // Kept for the whole call, so a copy and its removal never cross.
        let mut held = self.held.lock().unwrap();
        let stored = if to_disk { self.dir(base).and_then(|dir| store(&dir, &copy)) } else { Ok(()) };
        held.insert(copy.path.clone(), copy);
        stored
    }

    fn clear(&self, path: &str) {
        let mut held = self.held.lock().unwrap();
        held.remove(path);
        if let Some(dir) = self.own() {
            let _ = fs::remove_file(file(&dir, path));
        }
    }

    /// Writes what is held, unless the file changed or went away since: that stays as a copy to ask about.
    fn write_all(&self, base: &Path) {
        let held: Vec<Copy> = self.held.lock().unwrap().drain().map(|(_, copy)| copy).collect();
        for copy in held {
            let same = fs::read_to_string(&copy.path).is_ok_and(|disk| hash(&disk) == copy.base);
            if same && crate::files::write_synced(Path::new(&copy.path), &copy.text).is_ok() {
                self.clear(&copy.path);
            } else if let Ok(dir) = self.dir(base) {
                let _ = store(&dir, &copy);
            }
        }
        if let Some(dir) = self.own().filter(|dir| copies(dir).is_empty()) {
            let _ = fs::remove_dir_all(dir);
        }
    }
}

/// Keeps an edit in memory, and with `copy` also in the app data folder.
#[tauri::command(async)]
pub fn recovery_hold(app: tauri::AppHandle, root: String, path: String, base: String, text: String, copy: bool) -> Result<(), String> {
    let at = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64;
    let edit = Copy { root, path, base: hash(&base), text, at };
    app.state::<Recovery>().hold(&folder(&app)?, edit, copy)
}

/// The file on disk has it all.
#[tauri::command(async)]
pub fn recovery_clear(app: tauri::AppHandle, path: String) {
    app.state::<Recovery>().clear(&path);
}

#[tauri::command(async)]
pub fn recovery_list(app: tauri::AppHandle, root: String) -> Result<Vec<Found>, String> {
    Ok(list(&folder(&app)?, app.state::<Recovery>().own().as_deref(), &root))
}

/// Forgets the copies of these files left by a crash, once restored or discarded.
#[tauri::command(async)]
pub fn recovery_drop(app: tauri::AppHandle, paths: Vec<String>) -> Result<(), String> {
    let gone = dead(&folder(&app)?);
    for path in &paths {
        app.state::<Recovery>().clear(path);
        for dir in &gone {
            let _ = fs::remove_file(file(dir, path));
        }
    }
    gone.iter().for_each(|dir| tidy(dir));
    Ok(())
}

/// On quit.
pub fn finish(app: &tauri::AppHandle) {
    if let Ok(base) = folder(app) {
        app.state::<Recovery>().write_all(&base);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Place(PathBuf);
    impl Place {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("brisa-recovery-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(dir.join("p")).unwrap();
            Self(dir)
        }
        fn base(&self) -> PathBuf {
            self.0.join("copies")
        }
        fn root(&self) -> String {
            self.0.join("p").to_string_lossy().into_owned()
        }
        fn write(&self, name: &str, text: &str) -> String {
            let path = self.0.join("p").join(name);
            fs::write(&path, text).unwrap();
            path.to_string_lossy().into_owned()
        }
        fn edit(&self, path: &str, base: &str, text: &str, at: u64) -> Copy {
            let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis() as u64;
            Copy { root: self.root(), path: path.into(), base: hash(base), text: text.into(), at: now + at * 60_000 }
        }
    }
    impl Drop for Place {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_crash_leaves_copies_and_a_running_window_does_not() {
        let place = Place::new("crash");
        let a = place.write("a.ts", "old");
        let first = Recovery::default();
        first.hold(&place.base(), place.edit(&a, "old", "new", 0), true).unwrap();
        // Still running: another window must not offer its edits.
        assert!(list(&place.base(), None, &place.root()).is_empty());
        drop(first);
        let found = list(&place.base(), None, &place.root());
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].text.as_str(), found[0].disk.as_deref(), found[0].changed), ("new", Some("old"), false));
        assert!(list(&place.base(), None, "/other").is_empty());
        // Another program wrote the file meanwhile.
        fs::write(&a, "theirs").unwrap();
        assert!(list(&place.base(), None, &place.root())[0].changed);
        // The edit is on disk already: nothing to offer.
        fs::write(&a, "new").unwrap();
        assert!(list(&place.base(), None, &place.root()).is_empty());
    }

    #[test]
    fn the_newest_copy_wins() {
        let place = Place::new("newest");
        let a = place.write("a.ts", "old");
        for (text, at) in [("second", 2), ("first", 1)] {
            Recovery::default().hold(&place.base(), place.edit(&a, "old", text, at), true).unwrap();
        }
        assert_eq!(list(&place.base(), None, &place.root())[0].text, "second");
    }

    #[test]
    fn quitting_writes_what_is_held_but_never_over_another_change() {
        let place = Place::new("quit");
        let (a, b) = (place.write("a.ts", "old"), place.write("b.ts", "theirs"));
        let recovery = Recovery::default();
        // One was never copied, only held in memory.
        recovery.hold(&place.base(), place.edit(&a, "old", "new", 0), false).unwrap();
        recovery.hold(&place.base(), place.edit(&b, "old", "mine", 0), true).unwrap();
        recovery.write_all(&place.base());
        assert_eq!(fs::read_to_string(&a).unwrap(), "new");
        assert_eq!(fs::read_to_string(&b).unwrap(), "theirs");
        drop(recovery);
        let found = list(&place.base(), None, &place.root());
        assert_eq!(found.iter().map(|f| f.text.as_str()).collect::<Vec<_>>(), ["mine"]);
    }

    #[test]
    fn a_written_file_leaves_no_copy() {
        let place = Place::new("clear");
        let a = place.write("a.ts", "old");
        let recovery = Recovery::default();
        recovery.hold(&place.base(), place.edit(&a, "old", "new", 0), true).unwrap();
        recovery.clear(&a);
        recovery.write_all(&place.base());
        assert_eq!(fs::read_to_string(&a).unwrap(), "old");
        drop(recovery);
        assert!(list(&place.base(), None, &place.root()).is_empty());
        assert_eq!(fs::read_dir(place.base()).unwrap().count(), 0);
    }
}
