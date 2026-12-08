//! Looks inside zip and tar archives. Nothing is ever extracted to disk.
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

/// The unpacked bytes of a tar archive, or `None` for a zip.
fn tar_stream(path: &str) -> Result<Option<Box<dyn Read>>> {
    let name = path.to_lowercase();
    let gzip = [".tar.gz", ".tgz", ".crate"]
        .iter()
        .any(|end| name.ends_with(end));
    if !gzip && !name.ends_with(".tar") {
        return Ok(None);
    }
    let file = BufReader::new(File::open(path).map_err(err)?);
    Ok(Some(if gzip {
        Box::new(MultiGzDecoder::new(file))
    } else {
        Box::new(file)
    }))
}

fn zip(path: &str) -> Result<zip::ZipArchive<BufReader<File>>> {
    let file = BufReader::new(File::open(path).map_err(err)?);
    zip::ZipArchive::new(file).map_err(err)
}

fn list(path: &str) -> Result<Listing> {
    let mut items = Vec::new();
    let mut more = false;
    if let Some(stream) = tar_stream(path)? {
        let mut tar = tar::Archive::new(stream.take(TAR_LIMIT));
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
    } else {
        let mut zip = zip(path)?;
        more = zip.len() > LIST_LIMIT;
        for index in 0..zip.len().min(LIST_LIMIT) {
            // Raw: names and sizes are readable even for encrypted entries.
            let entry = zip.by_index_raw(index).map_err(err)?;
            items.push(Item {
                index,
                name: entry.name().map_err(err)?.into_owned(),
                size: entry.size(),
                dir: entry.is_dir(),
            });
        }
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
    if let Some(stream) = tar_stream(path)? {
        let mut tar = tar::Archive::new(stream.take(TAR_LIMIT));
        let entry = tar.entries().map_err(err)?.nth(index);
        let entry = entry.ok_or_else(changed)?.map_err(err)?;
        if String::from_utf8_lossy(&entry.path_bytes()) != name {
            return Err(changed());
        }
        if !entry.header().entry_type().is_file() {
            return Err("A link or special file, with no content of its own".into());
        }
        capped(entry)
    } else {
        let mut zip = zip(path)?;
        {
            let entry = zip.by_index_raw(index).map_err(|_| changed())?;
            if entry.name().map_err(err)? != name {
                return Err(changed());
            }
            if entry.encrypted() {
                return Err("This file is encrypted".into());
            }
        }
        capped(zip.by_index(index).map_err(err)?)
    }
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
    let found = fs::metadata(path).map_err(err)?;
    let modified = found.modified().map_err(err)?;
    let since = modified.duration_since(UNIX_EPOCH).map_err(err)?;
    Ok(format!("{}:{}", found.len(), since.as_nanos()))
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
    fn lists_and_reads_a_zip() {
        let path = temp("a.jar");
        let mut writer = zip::ZipWriter::new(File::create(&path).unwrap());
        let options = zip::write::SimpleFileOptions::default();
        writer.add_directory("src/", options).unwrap();
        writer.start_file("src/a.txt", options).unwrap();
        writer.write_all(b"hello hello hello").unwrap();
        writer.start_file("big.bin", options).unwrap();
        writer
            .write_all(&vec![0; PREVIEW_LIMIT as usize + 1])
            .unwrap();
        writer.finish().unwrap();
        let file = path.to_str().unwrap();

        let listing = list(file).unwrap();
        assert_eq!(
            names(&listing),
            [
                ("src/", 0, true),
                ("src/a.txt", 17, false),
                ("big.bin", PREVIEW_LIMIT + 1, false)
            ]
        );
        assert_eq!(read(file, 1, "src/a.txt").unwrap(), b"hello hello hello");
        assert!(read(file, 1, "other.txt").unwrap_err().contains("changed"));
        assert!(read(file, 2, "big.bin").unwrap_err().contains("too large"));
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
        for name in ["c.zip", "c.tgz"] {
            let path = temp(name);
            fs::write(&path, "just some text").unwrap();
            assert!(list(path.to_str().unwrap()).is_err(), "{name}");
            fs::remove_file(path).unwrap();
        }
    }
}
