//! The project's files as the last search listed them. Asking git again costs more than the search itself,
//! which runs on every key.

use std::{
    collections::HashMap,
    sync::{Arc, LazyLock, Mutex},
    time::{Duration, Instant},
};

/// Some changes tell nothing: new global ignore rules, or a tracked file inside `node_modules`.
const FRESH: Duration = Duration::from_secs(10);

#[derive(Default)]
struct Listing {
    /// How many changes the project had.
    changes: u64,
    kept: Option<(Instant, Arc<Vec<String>>)>,
}

/// Only of watched projects: in others nobody tells about changes.
static WATCHED: LazyLock<Mutex<HashMap<String, Listing>>> = LazyLock::new(Default::default);

pub fn watched(root: &str) {
    WATCHED.lock().unwrap().insert(root.to_owned(), Listing::default());
}

pub fn unwatched(root: &str) {
    WATCHED.lock().unwrap().remove(root);
}

/// Something in the project changed, so its files are listed again.
pub fn changed(root: &str) {
    if let Some(listing) = WATCHED.lock().unwrap().get_mut(root) {
        listing.changes += 1;
        listing.kept = None;
    }
}

/// Every file of the project, sorted, each once.
pub async fn files(root: &str) -> Arc<Vec<String>> {
    let changes = {
        let watched = WATCHED.lock().unwrap();
        let listing = watched.get(root);
        if let Some((_, files)) = listing.and_then(|l| l.kept.as_ref()).filter(|(at, _)| at.elapsed() < FRESH) {
            return files.clone();
        }
        listing.map(|l| l.changes)
    };
    let mut files = crate::files::list_files(root.to_owned()).await;
    files.sort_unstable();
    files.dedup();
    let files = Arc::new(files);
    // Not kept when something changed meanwhile.
    if let Some(listing) = WATCHED.lock().unwrap().get_mut(root).filter(|l| Some(l.changes) == changes) {
        listing.kept = Some((Instant::now(), files.clone()));
    }
    files
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn lists_again_only_after_a_change() {
        let dir = std::env::temp_dir().join(format!("brisa-listing-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("b"), "").unwrap();
        let root = dir.to_str().unwrap().to_owned();
        let count = || tauri::async_runtime::block_on(files(&root)).len();
        assert_eq!(count(), 1);
        fs::write(dir.join("a"), "").unwrap();
        assert_eq!(count(), 2, "not watched, so never kept");
        watched(&root);
        assert_eq!(count(), 2);
        fs::write(dir.join("c"), "").unwrap();
        assert_eq!(count(), 2);
        changed(&root);
        assert_eq!(*tauri::async_runtime::block_on(files(&root)), ["a", "b", "c"]);
        unwatched(&root);
        fs::remove_file(dir.join("a")).unwrap();
        assert_eq!(count(), 2);
        fs::remove_dir_all(dir).unwrap();
    }
}
