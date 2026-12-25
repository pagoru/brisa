//! Copies of a database next to it, in a folder that git ignores: `backups/<name>--<time>.db`, each with a small file
//! that says why. Those of Deno KRV are made the same way (app/core/krv/backups.ts).

use super::{
    file::{self, How, changed_rows, count, err, look, one, part},
    project::{read, write},
    service::milliseconds,
};
use crate::db::Result;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
    time::SystemTime,
};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Saved {
    #[serde(default)]
    name: String,
    /// Milliseconds.
    at: i64,
    why: String,
    /// Made by Brisa, so it goes when there are newer ones.
    auto: bool,
    rows: i64,
}

fn folder(path: &Path) -> PathBuf {
    path.parent().unwrap_or(Path::new(".")).join("backups")
}

fn name_of(path: &Path) -> String {
    path.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

/// The newest first.
pub fn list(path: &Path) -> Vec<Saved> {
    let (folder, start) = (folder(path), format!("{}--", name_of(path)));
    let mut all: Vec<Saved> = fs::read_dir(&folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?.strip_suffix(".json")?.to_owned();
            if !name.starts_with(&start) || !name.ends_with(".db") || !folder.join(&name).is_file() {
                return None;
            }
            Some(Saved { name, ..serde_json::from_str(&read(&e.path())?).ok()? })
        })
        .collect();
    all.sort_by(|a, b| (b.at, &b.name).cmp(&(a.at, &a.name)));
    all
}

pub fn path_of(path: &Path, name: &str) -> Result<PathBuf> {
    if list(path).iter().any(|b| b.name == name) { Ok(folder(path).join(name)) } else { Err("This backup is not there any more.".into()) }
}

/// With how many rows are different now.
pub fn shown(path: &Path, how: How) -> Result<Vec<Value>> {
    let show = |b: Saved| {
        let file = folder(path).join(&b.name);
        let since = changed_rows(path, &file, how).unwrap_or(None);
        json!({ "name": b.name, "at": b.at, "why": b.why, "rows": b.rows, "size": fs::metadata(&file).map_or(0, |m| m.len()), "since": since })
    };
    Ok(list(path).into_iter().map(show).collect())
}

pub fn make(path: &Path, why: &str, auto: bool, keep: usize, how: How) -> Result<String> {
    let folder = folder(path);
    let clock = look(path, how)?;
    let stamp: String = one(&clock, "SELECT strftime('%Y-%m-%dT%H-%M-%f', 'now')")?;
    std::mem::drop(clock);
    let base = format!("{}--{}", name_of(path), stamp.replace('.', "-"));
    // Two in the same moment.
    let name = (0..).map(|n| if n == 0 { format!("{base}Z.db") } else { format!("{base}Z-{n}.db") }).find(|n| !folder.join(n).exists()).unwrap_or_default();
    fs::create_dir_all(&folder).map_err(err)?;
    if !folder.join(".gitignore").exists() {
        write(&folder.join(".gitignore"), "*\n")?;
    }
    let to = folder.join(&name);
    file::snapshot(path, &to, how)?;
    let rows = count(&look(&to, how)?)?;
    let about = Saved { name: String::new(), at: milliseconds(SystemTime::now()), why: why.into(), auto, rows };
    // Last, as one without it is not listed.
    write(&part(&to, ".json"), &serde_json::to_string(&about).map_err(err)?)?;
    for old in list(path).iter().filter(|b| b.auto).skip(keep.max(1)) {
        drop_one(&folder.join(&old.name))?;
    }
    Ok(name)
}

fn drop_one(file: &Path) -> Result<()> {
    fs::remove_file(part(file, ".json")).map_err(err)?;
    file::remove(file)
}

pub fn drop(path: &Path, name: &str) -> Result<()> {
    drop_one(&path_of(path, name)?)
}

/// They follow a database to its new name, or they could not be found again.
pub fn moved(from: &Path, to: &Path) -> Result<()> {
    let (was, now) = (folder(from), folder(to));
    for old in list(from) {
        fs::create_dir_all(&now).map_err(err)?;
        if !now.join(".gitignore").exists() {
            write(&now.join(".gitignore"), "*\n")?;
        }
        let next = format!("{}{}", name_of(to), &old.name[name_of(from).len()..]);
        // The one that tells of it last, as one without it is not listed.
        fs::rename(was.join(&old.name), now.join(&next)).map_err(err)?;
        fs::rename(part(&was.join(&old.name), ".json"), part(&now.join(&next), ".json")).map_err(err)?;
    }
    Ok(())
}

/// Whether the first opening of the day should make one.
pub fn due(path: &Path, how: How) -> Result<bool> {
    let Some(last) = list(path).into_iter().next() else { return Ok(count(&look(path, how)?)? > 0) };
    let db = look(path, how)?;
    let today = db.query_row("SELECT date(?1 / 1000, 'unixepoch', 'localtime') = date('now', 'localtime')", [last.at], |r| r.get::<_, bool>(0)).map_err(file::told)?;
    if today {
        return Ok(false);
    }
    // Of a big one, whether the file was written since is enough.
    let since = changed_rows(path, &folder(path).join(&last.name), how)?;
    Ok(since.map_or_else(|| fs::metadata(path).and_then(|m| m.modified()).is_ok_and(|m| milliseconds(m) > last.at), |n| n > 0))
}
