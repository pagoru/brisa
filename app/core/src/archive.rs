//! Looks inside zip and tar archives. Nothing is ever extracted to disk.
use flate2::read::MultiGzDecoder;
use std::{
    collections::HashMap,
    fs::{self, File},
    io::{BufReader, Read, Write},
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
    /// Text files in it can be changed and saved. Only zips can.
    editable: bool,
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
    let mut editable = false;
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
        editable = true;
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
    Ok(Listing {
        items,
        more,
        editable,
    })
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

#[derive(serde::Deserialize)]
pub struct Edit {
    name: String,
    text: String,
}

/// Writes the zip again with the edited files replaced. Other entries are copied as they are.
fn write(path: &str, stamp: &str, edits: Vec<Edit>) -> Result<()> {
    if stamp != stamp_of(path)? {
        return Err("The archive changed on disk. Reopen it".into());
    }
    let mut source = zip(path)?;
    let mut edits: HashMap<String, String> = edits.into_iter().map(|e| (e.name, e.text)).collect();
    let temp = format!("{path}.brisa-tmp");
    let mut out = zip::ZipWriter::new(File::create(&temp).map_err(err)?);
    let done = (|| -> Result<()> {
        out.set_raw_comment(source.comment().into()).map_err(err)?;
        for index in 0..source.len() {
            let name = source.by_index_raw(index).map_err(err)?.name().map_err(err)?.into_owned();
            match edits.remove(&name) {
                Some(text) => {
                    let old = source.by_index_raw(index).map_err(err)?;
                    if old.encrypted() {
                        return Err(format!("{name} is encrypted"));
                    }
                    let mut options = zip::write::SimpleFileOptions::default()
                        .compression_method(zip::CompressionMethod::Deflated);
                    if let Some(mode) = old.unix_mode() {
                        options = options.unix_permissions(mode);
                    }
                    drop(old);
                    out.start_file(name, options).map_err(err)?;
                    out.write_all(text.as_bytes()).map_err(err)?;
                }
                None => out
                    .raw_copy_file(source.by_index_raw(index).map_err(err)?)
                    .map_err(err)?,
            }
        }
        if let Some(name) = edits.keys().next() {
            return Err(format!("{name} is not in the archive anymore"));
        }
        out.finish().map_err(err)?;
        Ok(())
    })();
    match done.and_then(|_| fs::rename(&temp, path).map_err(err)) {
        Ok(()) => Ok(()),
        Err(e) => {
            let _ = fs::remove_file(&temp);
            Err(e)
        }
    }
}

#[tauri::command]
pub async fn archive_write(path: String, stamp: String, edits: Vec<Edit>) -> Result<()> {
    spawn_blocking(move || write(&path, &stamp, edits)).await.map_err(err)?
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
    fn detects_a_zip_by_content_and_rewrites_edited_files() {
        let path = temp("noext");
        let mut writer = zip::ZipWriter::new(File::create(&path).unwrap());
        let options = zip::write::SimpleFileOptions::default();
        writer.start_file("a.txt", options).unwrap();
        writer.write_all(b"one").unwrap();
        writer.start_file("b/c.txt", options).unwrap();
        writer.write_all(b"two").unwrap();
        writer.finish().unwrap();
        let file = path.to_str().unwrap();
        assert!(is_zip(file));
        assert!(list(file).unwrap().editable);

        let stale = write(file, "0:0", vec![]).unwrap_err();
        assert!(stale.contains("changed"));
        let stamp = stamp_of(file).unwrap();
        let edit = |name: &str, text: &str| Edit { name: name.into(), text: text.into() };
        write(file, &stamp, vec![edit("b/c.txt", "changed")]).unwrap();
        assert_eq!(read(file, 0, "a.txt").unwrap(), b"one");
        assert_eq!(read(file, 1, "b/c.txt").unwrap(), b"changed");
        let stamp = stamp_of(file).unwrap();
        assert!(write(file, &stamp, vec![edit("gone.txt", "x")]).is_err());
        assert!(!PathBuf::from(format!("{file}.brisa-tmp")).exists());
        assert_eq!(read(file, 1, "b/c.txt").unwrap(), b"changed");

        fs::write(&path, "just some text").unwrap();
        assert!(!is_zip(file));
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
