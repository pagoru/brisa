//! Images of issues: `images/<hash>-<name>.<ext>` on the `issues` branch, linked from an issue as
//! `../images/…`, which works from `open/` and `closed/` alike. One that was added is kept in the app's data
//! until the change that links it is committed.

use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    path::Path,
    time::{Duration, SystemTime},
};

pub const FOLDER: &str = "images/";
const LINK: &str = "](../images/";
const KINDS: [&str; 5] = ["png", "jpg", "jpeg", "gif", "webp"];
const MOST_BYTES: usize = 10 * 1024 * 1024;
/// One that no issue was saved with is thrown away after this.
const KEPT: Duration = Duration::from_secs(30 * 24 * 60 * 60);

/// Only names this file makes, or plain ones added by hand: never a path.
pub fn valid(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(stem, kind)| {
        !stem.is_empty()
            && stem.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
            && KINDS.contains(&kind.to_ascii_lowercase().as_str())
    })
}

/// The images an issue's text links.
pub fn linked(text: &str) -> HashSet<&str> {
    text.split(LINK)
        .skip(1)
        .filter_map(|rest| rest.split([')', ' ', '\n']).next())
        .filter(|name| valid(name))
        .collect()
}

/// The same bytes get the same name, so no image is stored twice.
pub fn keep(folder: &Path, from: &str, bytes: &[u8]) -> Result<String, String> {
    let (stem, kind) = from.rsplit_once('.').unwrap_or((from, ""));
    let kind = kind.to_ascii_lowercase();
    if !KINDS.contains(&kind.as_str()) {
        return Err(format!("{from}: only PNG, JPEG, GIF and WebP images"));
    }
    if bytes.len() > MOST_BYTES {
        return Err(format!("{from}: an image can have 10 MB at most"));
    }
    let hash: String = Sha256::digest(bytes).iter().take(6).map(|byte| format!("{byte:02x}")).collect();
    let name = format!("{hash}-{}.{kind}", super::text::slug(stem));
    fs::create_dir_all(folder)
        .and_then(|()| fs::write(folder.join(&name), bytes))
        .map_err(|e| format!("Could not keep the image: {e}"))?;
    Ok(name)
}

/// Removes old ones that none of the `waiting` texts links.
pub fn prune(folder: &Path, waiting: &[String]) {
    let wanted: HashSet<&str> = waiting.iter().flat_map(|text| linked(text)).collect();
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let old = entry
            .metadata()
            .and_then(|m| m.modified())
            .is_ok_and(|at| SystemTime::now().duration_since(at).is_ok_and(|age| age > KEPT));
        if old && entry.file_name().to_str().is_some_and(|name| !wanted.contains(name)) {
            let _ = fs::remove_file(entry.path());
        }
    }
}
