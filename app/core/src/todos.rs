//! Which files of the project may hold a TODO comment. The client reads those and finds the comments, as it knows
//! the comment syntax of each language (`app/client/todo/scan.ts`).

use regex::bytes::Regex;
use std::{
    collections::HashMap,
    fs,
    path::Path,
    sync::{LazyLock, Mutex},
    time::UNIX_EPOCH,
};

/// Bigger files are data or bundles. `scan.ts` has the same limit.
const SIZE_LIMIT: u64 = 1_000_000;

static WORDS: LazyLock<Regex> = LazyLock::new(|| Regex::new("TODO|FIXME|@todo").unwrap());

/// What each file was when it was last read, and whether it had one of the words. By project.
type Seen = HashMap<String, (String, bool)>;
static SEEN: LazyLock<Mutex<HashMap<String, Seen>>> = LazyLock::new(Default::default);

#[derive(serde::Serialize)]
pub struct Found {
    /// Relative to the project.
    path: String,
    /// Changes when the file does.
    stamp: String,
}

#[derive(serde::Serialize)]
pub struct Todos {
    files: Vec<Found>,
    /// Those of `open` that belong to the project: not ignored, nor outside it.
    open: Vec<String>,
}

fn has_word(bytes: &[u8]) -> bool {
    !bytes.contains(&0) && WORDS.is_match(bytes)
}

fn look(root: &str, paths: Vec<String>, before: &Seen) -> (Vec<Found>, Seen) {
    let mut files = Vec::new();
    let mut now = Seen::with_capacity(paths.len());
    for path in paths {
        let full = Path::new(root).join(&path);
        let (stamp, found) = if let Some(read) = crate::zips::read(&full, SIZE_LIMIT) {
            // In memory already, so it is read each time.
            let Ok(bytes) = read else { continue };
            use std::hash::{DefaultHasher, Hash, Hasher};
            let mut hash = DefaultHasher::new();
            bytes.hash(&mut hash);
            (hash.finish().to_string(), has_word(&bytes))
        } else {
            // Links are skipped, as in Find in Files.
            let Ok(meta) = fs::symlink_metadata(&full) else { continue };
            if !meta.is_file() || meta.len() > SIZE_LIMIT {
                continue;
            }
            let time = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).unwrap_or_default();
            let stamp = format!("{}:{}", time.as_nanos(), meta.len());
            let found = match before.get(&path) {
                Some((old, found)) if *old == stamp => *found,
                _ => fs::read(&full).is_ok_and(|bytes| has_word(&bytes)),
            };
            (stamp, found)
        };
        if found {
            files.push(Found { path: path.clone(), stamp: stamp.clone() });
        }
        now.insert(path, (stamp, found));
    }
    (files, now)
}

/// Files that did not change since the last call are not read again.
#[tauri::command]
pub async fn todo_files(root: String, open: Vec<String>) -> Result<Todos, String> {
    let mut paths = crate::files::list_files(root.clone()).await;
    paths.sort_unstable();
    paths.dedup();
    let open = open.into_iter().filter(|path| paths.binary_search(path).is_ok()).collect();
    crate::git::run::blocking(move || {
        let before = SEEN.lock().unwrap().get(&root).cloned().unwrap_or_default();
        let (files, now) = look(&root, paths, &before);
        SEEN.lock().unwrap().insert(root, now);
        Ok(Todos { files, open })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_files_with_a_word_and_follows_changes() {
        let dir = std::env::temp_dir().join(format!("brisa-todos-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(".gitignore"), "ignored.ts\n").unwrap();
        fs::write(dir.join("ignored.ts"), "// TODO no").unwrap();
        fs::write(dir.join("a.ts"), "// TODO yes").unwrap();
        fs::write(dir.join("b.ts"), "nothing").unwrap();
        fs::write(dir.join("c.bin"), "TODO\0").unwrap();
        let root = dir.to_str().unwrap().to_owned();
        let run = || {
            let open = vec!["b.ts".into(), "ignored.ts".into()];
            tauri::async_runtime::block_on(todo_files(root.clone(), open)).unwrap()
        };
        let names = |todos: &Todos| todos.files.iter().map(|f| f.path.clone()).collect::<Vec<_>>();
        let first = run();
        assert_eq!(names(&first), ["a.ts"]);
        assert_eq!(first.open, ["b.ts"]);
        assert_eq!(run().files[0].stamp, first.files[0].stamp);
        fs::write(dir.join("a.ts"), "done").unwrap();
        fs::write(dir.join("b.ts"), "/* FIXME: now */").unwrap();
        assert_eq!(names(&run()), ["b.ts"]);
        fs::remove_dir_all(dir).unwrap();
    }
}
