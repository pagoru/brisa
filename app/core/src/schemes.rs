//! The color schemes people write: the `.json` files of `schemes/` beside `settings.json`. The UI
//! parses them (app/client/schemes). Settings sync carries them all as one JSON object.
use std::{
    collections::BTreeMap,
    fs,
    io::{ErrorKind, Write},
    path::Path,
    time::SystemTime,
};

type Result<T> = std::result::Result<T, String>;

pub const FOLDER: &str = "schemes";
/// Nobody writes a scheme this long; it keeps a stray file from being read and synced.
const MAX: u64 = 200_000;

/// A plain file name. Names also come from the sync repository, so nothing may lead out of the folder.
pub fn valid_name(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".json") else {
        return false;
    };
    let word = |c: char| c.is_alphanumeric() || c == '_';
    name.len() <= 200
        && stem.starts_with(word)
        && stem.chars().all(|c| word(c) || " .-".contains(c))
}

/// Every scheme file by name. A missing folder is an empty one.
pub fn read(config: &Path) -> Result<BTreeMap<String, String>> {
    let folder = config.join(FOLDER);
    let entries = match fs::read_dir(&folder) {
        Ok(entries) => entries,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(BTreeMap::new()),
        Err(e) => return Err(format!("{}: {e}", folder.display())),
    };
    let mut files = BTreeMap::new();
    for entry in entries.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        // `fs::metadata` follows links, as into a dotfiles repository.
        let fits = fs::metadata(entry.path()).is_ok_and(|m| m.is_file() && m.len() <= MAX);
        if !valid_name(&name) || !fits {
            continue;
        }
        match fs::read_to_string(entry.path()) {
            Ok(text) => _ = files.insert(name, text),
            // Deleted just now, or not text.
            Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::InvalidData) => {}
            // Left out, it would look deleted to the other computers.
            Err(e) => return Err(format!("{name}: {e}")),
        }
    }
    Ok(files)
}

/// All of them as one text, for sync.
pub fn bundle(files: &BTreeMap<String, String>) -> Result<String> {
    serde_json::to_string_pretty(files)
        .map(|text| text + "\n")
        .map_err(|e| e.to_string())
}

/// Makes the folder hold what `merged` says. Only files that `expected` had are deleted.
pub fn unbundle(config: &Path, expected: Option<&str>, merged: &str) -> Result<()> {
    let parse = |text: &str| {
        serde_json::from_str::<BTreeMap<String, String>>(text).map_err(|e| e.to_string())
    };
    let before = expected.map(parse).transpose()?.unwrap_or_default();
    let after = parse(merged)?;
    if let Some(name) = after.keys().find(|name| !valid_name(name)) {
        return Err(format!("{name} is not a name for a color scheme"));
    }
    for (name, text) in &after {
        if before.get(name) != Some(text) {
            crate::sync::write(&config.join(FOLDER), name, text)?;
        }
    }
    for name in before.keys().filter(|name| valid_name(name)) {
        if !after.contains_key(name) {
            fs::remove_file(config.join(FOLDER).join(name)).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// When a scheme was last saved or deleted.
pub fn modified(config: &Path) -> Option<SystemTime> {
    let folder = config.join(FOLDER);
    let time = |path: &Path| fs::metadata(path).and_then(|m| m.modified()).ok();
    let files = fs::read_dir(&folder).ok()?.flatten();
    files
        .filter_map(|entry| time(&entry.path()))
        .chain(time(&folder))
        .max()
}

#[derive(serde::Serialize)]
pub struct File {
    name: String,
    text: String,
}

#[derive(serde::Serialize)]
pub struct Schemes {
    /// The folder, also while it does not exist.
    path: String,
    files: Vec<File>,
}

#[tauri::command]
pub async fn schemes_read() -> Result<Schemes> {
    let config = crate::settings::folder()?;
    Ok(Schemes {
        path: config.join(FOLDER).to_string_lossy().into_owned(),
        files: read(&config)?
            .into_iter()
            .map(|(name, text)| File { name, text })
            .collect(),
    })
}

fn create(config: &Path, name: &str, text: &str) -> Result<()> {
    if !valid_name(name) {
        return Err(format!("{name} is not a name for a color scheme"));
    }
    let folder = config.join(FOLDER);
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    fs::File::create_new(folder.join(name))
        .and_then(|mut file| file.write_all(text.as_bytes()))
        .map_err(|e| format!("{name}: {e}"))
}

/// Never over a file that is there.
#[tauri::command]
pub async fn scheme_create(name: String, text: String) -> Result<()> {
    create(&crate::settings::folder()?, &name, &text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_names() {
        for good in ["Mine.json", "my scheme-2.json", "Año_1.5.json"] {
            assert!(valid_name(good), "{good}");
        }
        for bad in [
            "a.txt",
            ".json",
            ".a.json",
            "../a.json",
            "a/b.json",
            "a\\b.json",
            "C:a.json",
            "-a.json",
        ] {
            assert!(!valid_name(bad), "{bad}");
        }
    }

    #[test]
    fn keeps_files_it_was_not_told_about() {
        let config = std::env::temp_dir().join(format!("brisa-schemes-{}", std::process::id()));
        let _ = fs::remove_dir_all(&config);
        assert!(read(&config).unwrap().is_empty());
        create(&config, "a.json", "1").unwrap();
        create(&config, "b.json", "2").unwrap();
        assert!(create(&config, "a.json", "other").is_err());
        let known = bundle(&read(&config).unwrap()).unwrap();
        // Written while the merge was going on.
        create(&config, "new.json", "3").unwrap();
        unbundle(
            &config,
            Some(&known),
            r#"{"b.json": "changed", "c.json": "4"}"#,
        )
        .unwrap();
        let found: Vec<_> = read(&config).unwrap().into_iter().collect();
        let expected = [("b.json", "changed"), ("c.json", "4"), ("new.json", "3")];
        assert_eq!(found, expected.map(|(a, b)| (a.to_owned(), b.to_owned())));
        assert!(unbundle(&config, None, r#"{"../x.json": "1"}"#).is_err());
        assert!(!config.join("x.json").exists());
        fs::remove_dir_all(&config).unwrap();
    }
}
