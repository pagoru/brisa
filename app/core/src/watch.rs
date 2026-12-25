//! Watching a project for changes, without the folders whose changes nobody looks at.

use notify::{Event, RecommendedWatcher};
use std::{
    path::Path,
    sync::{Arc, Mutex},
};

/// Watches until it is dropped.
pub type Watching = Arc<Mutex<RecommendedWatcher>>;

/// macOS and Windows watch a whole tree with one handle, so leaving folders out would save nothing.
#[cfg(not(target_os = "linux"))]
pub fn start(root: &Path, _skip: fn(&Path) -> bool, on_event: impl Fn(&Event) + Send + 'static) -> notify::Result<Watching> {
    use notify::Watcher as _;
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<Event>| {
        if let Ok(event) = event {
            on_event(&event);
        }
    })?;
    watcher.watch(root, notify::RecursiveMode::Recursive)?;
    Ok(Arc::new(Mutex::new(watcher)))
}

/// Linux watches each folder on its own, and an installed `node_modules` has thousands. `skip` says which
/// folders are left out, with all that is in them.
#[cfg(target_os = "linux")]
pub fn start(root: &Path, skip: fn(&Path) -> bool, on_event: impl Fn(&Event) + Send + 'static) -> notify::Result<Watching> {
    use notify::{
        EventKind,
        event::{CreateKind, ModifyKind, RenameMode},
    };
    // Folders are added on a thread of their own: the one that brings the events has to answer for it.
    let (found, new) = std::sync::mpsc::channel();
    let whole = root.to_owned();
    let watcher = notify::recommended_watcher(move |event: notify::Result<Event>| {
        let Ok(event) = event else { return };
        if event.need_rescan() {
            let _ = found.send(whole.clone());
        }
        if matches!(event.kind, EventKind::Create(CreateKind::Folder) | EventKind::Modify(ModifyKind::Name(RenameMode::To))) {
            for path in event.paths.iter().filter(|path| !skip(path)) {
                let _ = found.send(path.clone());
            }
        }
        on_event(&event);
    })?;
    let watching = Arc::new(Mutex::new(watcher));
    add(&watching, root, root, skip)?;
    let (weak, root) = (Arc::downgrade(&watching), root.to_owned());
    // Ends with the watcher, which holds the other end of the channel.
    std::thread::spawn(move || {
        while let Ok(folder) = new.recv() {
            let Some(watching) = weak.upgrade() else { return };
            if folder.is_dir() {
                let _ = add(&watching, &root, &folder, skip);
            }
        }
    });
    Ok(watching)
}

/// Watches `from` and the folders in it. Only the first one, or having too many, is an error.
#[cfg(target_os = "linux")]
fn add(watching: &Watching, root: &Path, from: &Path, skip: fn(&Path) -> bool) -> notify::Result<()> {
    use notify::Watcher as _;
    let real_root = root.canonicalize().unwrap_or_else(|_| root.to_owned());
    let mut linked = std::collections::HashSet::new();
    let mut left = vec![from.to_owned()];
    while let Some(folder) = left.pop() {
        // Before it is read, so nothing made in between is missed.
        let watched = watching.lock().unwrap().watch(&folder, notify::RecursiveMode::NonRecursive);
        if let Err(error) = watched {
            if folder == from || matches!(error.kind, notify::ErrorKind::MaxFilesWatch) {
                return Err(error);
            }
            continue;
        }
        for entry in std::fs::read_dir(&folder).into_iter().flatten().flatten() {
            let (path, Ok(kind)) = (entry.path(), entry.file_type()) else { continue };
            if skip(&path) {
                continue;
            }
            if kind.is_dir() {
                left.push(path);
            } else if kind.is_symlink()
                && let Ok(real) = path.canonicalize()
                // A link into the project tells nothing new, and one seen before could go around forever.
                && real.is_dir()
                && !real.starts_with(&real_root)
                && !real_root.starts_with(&real)
                && linked.insert(real)
            {
                left.push(path);
            }
        }
    }
    Ok(())
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use std::{fs, path::PathBuf, sync::mpsc, time::Duration};

    fn skip(path: &Path) -> bool {
        path.components().any(|c| c.as_os_str() == "node_modules")
    }

    /// Whether a change at `path` is told about.
    fn told(events: &mpsc::Receiver<PathBuf>, path: &Path) -> bool {
        while events.try_recv().is_ok() {}
        fs::write(path, "x").unwrap();
        while let Ok(changed) = events.recv_timeout(Duration::from_millis(400)) {
            if changed == path {
                return true;
            }
        }
        false
    }

    #[test]
    fn follows_folders_but_not_those_left_out() {
        let dir = std::env::temp_dir().join(format!("brisa-watch-{}", std::process::id()));
        let outside = dir.with_extension("outside");
        for old in [&dir, &outside] {
            let _ = fs::remove_dir_all(old);
        }
        fs::create_dir_all(dir.join("src/deep")).unwrap();
        fs::create_dir_all(dir.join("node_modules/a")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        let dir = dir.canonicalize().unwrap();
        let link = |to: &Path, name: &str| std::os::unix::fs::symlink(to, dir.join(name)).unwrap();
        link(&outside, "linked");
        link(&dir, "around");
        // Out of the project and around in there.
        std::os::unix::fs::symlink(&outside, outside.join("self")).unwrap();

        let (tell, events) = mpsc::channel();
        let watching = start(&dir, skip, move |event| {
            for path in &event.paths {
                let _ = tell.send(path.clone());
            }
        })
        .unwrap();
        assert!(told(&events, &dir.join("a.ts")));
        assert!(told(&events, &dir.join("src/deep/a.ts")));
        assert!(told(&events, &dir.join("linked/a.ts")));
        assert!(!told(&events, &dir.join("node_modules/a/a.js")));

        // Made later, with folders inside, and moved.
        let settle = || std::thread::sleep(Duration::from_millis(200));
        fs::create_dir_all(dir.join("new/in/it")).unwrap();
        settle();
        assert!(told(&events, &dir.join("new/in/it/a.ts")));
        fs::rename(dir.join("new"), dir.join("moved")).unwrap();
        settle();
        assert!(told(&events, &dir.join("moved/in/it/b.ts")));
        fs::create_dir_all(dir.join("moved/node_modules/b")).unwrap();
        settle();
        assert!(!told(&events, &dir.join("moved/node_modules/b/b.js")));

        // Dropped, it tells nothing, and its thread ends with it.
        drop(watching);
        settle();
        assert!(!told(&events, &dir.join("a.ts")));
        assert!(matches!(events.try_recv(), Err(mpsc::TryRecvError::Disconnected)));
        fs::remove_dir_all(&outside).unwrap();
        fs::remove_dir_all(dir).unwrap();
    }
}
