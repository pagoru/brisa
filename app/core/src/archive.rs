//! Looks inside tar archives, without extracting them. Zips are in zips.rs.
use flate2::read::MultiGzDecoder;
use std::{
    fs::{self, File},
    io::{BufReader, Read},
    time::UNIX_EPOCH,
};
use tauri::{async_runtime::spawn_blocking, ipc::Response};

type Result<T> = std::result::Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

const LIST_LIMIT: usize = 50_000;
const PREVIEW_LIMIT: u64 = 10_000_000;
/// How far into an unpacked tar to read. A tar has no index, so listing it reads through it.
const TAR_LIMIT: u64 = 4 << 30;

#[derive(serde::Serialize)]
pub struct Item {
    /// Place in the archive, which tells apart entries with the same name.
    index: usize,
    name: String,
    size: u64,
    dir: bool,
}

#[derive(serde::Serialize)]
pub struct Listing {
    items: Vec<Item>,
    /// There is more than was listed.
    more: bool,
}

/// The unpacked bytes of a tar archive.
fn tar_stream(path: &str) -> Result<Box<dyn Read>> {
    let name = path.to_lowercase();
    let gzip = [".tar.gz", ".tgz", ".crate"]
        .iter()
        .any(|end| name.ends_with(end));
    let file = BufReader::new(File::open(path).map_err(err)?);
    Ok(if gzip {
        Box::new(MultiGzDecoder::new(file))
    } else {
        Box::new(file)
    })
}

fn list(path: &str) -> Result<Listing> {
    let mut items = Vec::new();
    let mut more = false;
    let mut tar = tar::Archive::new(tar_stream(path)?.take(TAR_LIMIT));
    let mut failed = None;
    for (index, entry) in tar.entries().map_err(err)?.enumerate() {
        let entry = match entry {
            Ok(entry) => entry,
            Err(e) => {
                failed = Some(err(e));
                break;
            }
        };
        if items.len() == LIST_LIMIT {
            more = true;
            break;
        }
        items.push(Item {
            index,
            name: String::from_utf8_lossy(&entry.path_bytes()).into_owned(),
            size: entry.size(),
            dir: entry.header().entry_type().is_dir(),
        });
    }
    // Stopping at the limit is not a broken archive.
    match failed {
        Some(_) if tar.into_inner().limit() == 0 => more = true,
        Some(e) => return Err(e),
        None => {}
    }
    Ok(Listing { items, more })
}

/// The size in the archive is only a claim, so the limit is on what actually comes out.
fn capped(from: impl Read) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    from.take(PREVIEW_LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(err)?;
    if bytes.len() as u64 > PREVIEW_LIMIT {
        return Err("Larger than 10 MB, too large to preview".into());
    }
    Ok(bytes)
}

/// One entry's content. The name guards against the archive having changed since it was listed.
fn read(path: &str, index: usize, name: &str) -> Result<Vec<u8>> {
    let changed = || "The archive changed. Reopen it".to_string();
    let mut tar = tar::Archive::new(tar_stream(path)?.take(TAR_LIMIT));
    let entry = tar.entries().map_err(err)?.nth(index);
    let entry = entry.ok_or_else(changed)?.map_err(err)?;
    if String::from_utf8_lossy(&entry.path_bytes()) != name {
        return Err(changed());
    }
    if !entry.header().entry_type().is_file() {
        return Err("A link or special file, with no content of its own".into());
    }
    capped(entry)
}

#[tauri::command]
pub async fn archive_list(path: String) -> Result<Listing> {
    spawn_blocking(move || list(&path)).await.map_err(err)?
}

#[tauri::command]
pub async fn archive_read(path: String, index: usize, name: String) -> Result<Response> {
    let bytes = spawn_blocking(move || read(&path, index, &name)).await;
    bytes.map_err(err)?.map(Response::new)
}

/// Changes when the file does, so the view only reads the archive again when it has to.
#[tauri::command]
pub async fn archive_stamp(path: String) -> Result<String> {
    stamp_of(&path)
}

fn stamp_of(path: &str) -> Result<String> {
    let found = fs::metadata(path).map_err(err)?;
    let modified = found.modified().map_err(err)?;
    let since = modified.duration_since(UNIX_EPOCH).map_err(err)?;
    Ok(format!("{}:{}", found.len(), since.as_nanos()))
}

/// Whether the file starts like a zip, whatever its name says.
fn is_zip(path: &str) -> bool {
    let mut head = [0u8; 4];
    let read = File::open(path).and_then(|mut file| file.read_exact(&mut head));
    // Local file header, or the end record of an empty zip.
    read.is_ok() && (head == *b"PK\x03\x04" || head == *b"PK\x05\x06")
}

#[tauri::command]
pub async fn archive_is_zip(path: String) -> bool {
    spawn_blocking(move || is_zip(&path)).await.unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::Write, path::PathBuf};

    fn temp(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("brisa-archive-{}-{name}", std::process::id()))
    }

    fn names(listing: &Listing) -> Vec<(&str, u64, bool)> {
        let items = listing.items.iter();
        items.map(|i| (i.name.as_str(), i.size, i.dir)).collect()
    }

    #[test]
    fn detects_a_zip_by_content() {
        let path = temp("noext");
        for (bytes, zip) in [(&b"PK\x03\x04rest"[..], true), (b"PK\x05\x06", true), (b"PK", false), (b"just some text", false)] {
            fs::write(&path, bytes).unwrap();
            assert_eq!(is_zip(path.to_str().unwrap()), zip);
        }
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn lists_and_reads_a_tar_with_and_without_gzip() {
        let mut builder = tar::Builder::new(Vec::new());
        let mut header = tar::Header::new_gnu();
        header.set_size(3);
        header.set_mode(0o644);
        header.set_cksum();
        builder
            .append_data(&mut header, "docs/a.md", &b"abc"[..])
            .unwrap();
        let bytes = builder.into_inner().unwrap();
        let mut gzip = flate2::write::GzEncoder::new(Vec::new(), Default::default());
        gzip.write_all(&bytes).unwrap();

        for (name, content) in [("b.tar", bytes), ("b.tar.gz", gzip.finish().unwrap())] {
            let path = temp(name);
            fs::write(&path, content).unwrap();
            let file = path.to_str().unwrap();
            assert_eq!(names(&list(file).unwrap()), [("docs/a.md", 3, false)]);
            assert_eq!(read(file, 0, "docs/a.md").unwrap(), b"abc");
            fs::remove_file(path).unwrap();
        }
    }

    #[test]
    fn a_file_that_is_no_archive_is_an_error() {
        for name in ["c.tar", "c.tgz"] {
            let path = temp(name);
            fs::write(&path, "just some text").unwrap();
            assert!(list(path.to_str().unwrap()).is_err(), "{name}");
            fs::remove_file(path).unwrap();
        }
    }
}
