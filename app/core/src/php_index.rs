//! Which names each PHP file of a project declares and calls, so that the array inference
//! (app/client/php/arrays) reads only the files a question needs.
use regex::Regex;
use std::{
    collections::{BTreeSet, HashMap},
    fs,
    path::Path,
    sync::LazyLock,
    time::UNIX_EPOCH,
};

/// Larger files are generated or data.
const SIZE_LIMIT: u64 = 500_000;

/// The same as `PHP_EXTENSIONS` in app/client/php/files.ts.
const EXTENSIONS: [&str; 8] = [
    "php", "phtml", "inc", "module", "install", "theme", "profile", "engine",
];

// The same patterns as `names.ts`, which reads the files open in editors.
static DECLARES: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i-u)\b(?:function\s+&?|class\s+|interface\s+|trait\s+|enum\s+)\s*([a-z_]\w*)")
        .unwrap()
});
static CALLS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i-u)\b([a-z_]\w*)\s*\(").unwrap());

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct File {
    path: String,
    /// Changes when the file does.
    stamp: String,
    declares: Vec<String>,
    calls: Vec<String>,
}

#[derive(serde::Serialize, Default)]
pub struct Index {
    /// New and changed files.
    changed: Vec<File>,
    gone: Vec<String>,
}

fn is_php(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.rsplit_once('.').is_some_and(|(stem, extension)| {
        !stem.is_empty() && EXTENSIONS.contains(&extension.to_ascii_lowercase().as_str())
    })
}

fn names(pattern: &Regex, text: &str) -> Vec<String> {
    let found: BTreeSet<_> = pattern
        .captures_iter(text)
        .map(|it| it[1].to_lowercase())
        .collect();
    found.into_iter().collect()
}

fn index(root: &str, paths: &[String], known: &HashMap<String, String>) -> Index {
    let mut out = Index::default();
    let mut seen = BTreeSet::new();
    for path in paths.iter().filter(|path| is_php(path)) {
        let full = Path::new(root).join(path);
        // Links are skipped, as in the search: their target is listed itself or outside the project.
        let Ok(found) = fs::symlink_metadata(&full) else {
            continue;
        };
        if !found.is_file() || found.len() > SIZE_LIMIT {
            continue;
        }
        let saved = found.modified().ok();
        let saved = saved.and_then(|time| time.duration_since(UNIX_EPOCH).ok());
        let stamp = format!("{}-{}", saved.unwrap_or_default().as_nanos(), found.len());
        let full = full.to_string_lossy().into_owned();
        seen.insert(full.clone());
        if known.get(&full) == Some(&stamp) {
            continue;
        }
        let Ok(text) = fs::read_to_string(&full) else {
            seen.remove(&full);
            continue;
        };
        out.changed.push(File {
            declares: names(&DECLARES, &text),
            calls: names(&CALLS, &text),
            path: full,
            stamp,
        });
    }
    out.gone = known
        .keys()
        .filter(|path| !seen.contains(*path))
        .cloned()
        .collect();
    out
}

/// `known` has the stamp of each file already read, so only what changed is read again.
#[tauri::command]
pub async fn php_index(root: String, known: HashMap<String, String>) -> Result<Index, String> {
    let paths = crate::files::list_files(root.clone()).await;
    crate::git::run::blocking(move || Ok(index(&root, &paths, &known))).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_what_changed() {
        let root = std::env::temp_dir().join(format!("brisa-php-index-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        let text = "<?php final class Shop { public function &Rows() { return load ($x) + new Cart(1); } }";
        fs::write(root.join("a.php"), text).unwrap();
        fs::write(root.join("b.module"), "<?php function hook() {}").unwrap();
        fs::write(root.join("c.js"), "function no() {}").unwrap();
        let path = |name: &str| root.join(name).to_string_lossy().into_owned();
        let at = root.to_string_lossy().into_owned();
        let mut paths: Vec<String> = ["a.php", "b.module", "c.js", ".profile"]
            .map(String::from)
            .into();

        let first = index(&at, &paths, &HashMap::new());
        assert_eq!(first.changed.len(), 2);
        assert_eq!(first.changed[0].path, path("a.php"));
        assert_eq!(first.changed[0].declares, ["rows", "shop"]);
        assert_eq!(first.changed[0].calls, ["cart", "load", "rows"]);

        let known: HashMap<_, _> = first
            .changed
            .into_iter()
            .map(|f| (f.path, f.stamp))
            .collect();
        let unchanged = index(&at, &paths, &known);
        assert!(unchanged.changed.is_empty() && unchanged.gone.is_empty());
        fs::write(root.join("huge.PHP"), vec![b'x'; SIZE_LIMIT as usize + 1]).unwrap();
        paths.push("huge.PHP".into());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink("a.php", root.join("alias.php")).unwrap();
            paths.push("alias.php".into());
        }
        fs::write(root.join("b.module"), "<?php function other() {}").unwrap();
        paths.remove(0);
        let next = index(&at, &paths, &known);
        assert_eq!(next.gone, [path("a.php")]);
        assert_eq!(next.changed.len(), 1);
        assert_eq!(next.changed[0].declares, ["other"]);
        fs::remove_dir_all(&root).unwrap();
    }
}
