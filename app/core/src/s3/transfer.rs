//! Files between this computer and a bucket: uploads, downloads, and folders of a project that are kept in a bucket.

use super::{
    Failure, Result,
    client::{Ask, Body, Client, Flow, header, hex},
    files::{self, Entry},
    types,
};
use futures_util::{StreamExt, TryStreamExt, stream};
use md5::{Digest, Md5};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering::Relaxed},
    },
    time::Duration,
};

const MB: u64 = 1 << 20;
/// Larger files go in parts, and a lost connection only repeats one.
const WHOLE: u64 = 32 * MB;
/// S3 takes 10,000 of them.
const PARTS: u64 = 9000;

fn part_size(size: u64) -> u64 {
    size.div_ceil(PARTS).div_ceil(MB).max(16) * MB
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Sent {
    pub path: String,
    pub key: String,
    pub size: u64,
    pub exists: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Change {
    pub path: String,
    pub what: What,
    pub size: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum What {
    New,
    Changed,
    Gone,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Folder {
    folder: String,
    prefix: String,
    cache: String,
}

/// What a transfer has done so far.
#[derive(Default)]
pub struct Job {
    pub flow: Flow,
    pub files: AtomicU64,
    pub now: Mutex<String>,
}

impl Job {
    fn starts(&self, name: &str) {
        *self.now.lock().unwrap() = name.into();
    }
}

/// A file that is gone when this is.
pub struct Temp(pub PathBuf);

impl Temp {
    pub fn new() -> Result<Temp> {
        Self::within(&std::env::temp_dir())
    }

    fn within(folder: &Path) -> Result<Temp> {
        static LAST: AtomicU64 = AtomicU64::new(0);
        loop {
            let path = folder.join(format!(".brisa-{}-{}.part", std::process::id(), LAST.fetch_add(1, Relaxed)));
            let mut options = fs::File::options();
            options.write(true).create_new(true);
            #[cfg(unix)]
            std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o644 & if folder == std::env::temp_dir() { 0o600 } else { 0o777 });
            match options.open(&path) {
                Ok(_) => return Ok(Temp(path)),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
                Err(e) => return Err(format!("{}: {e}", folder.display()).into()),
            }
        }
    }
}

impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

fn at(path: &Path) -> impl Fn(std::io::Error) -> Failure + '_ {
    move |e| format!("{}: {e}", path.display()).into()
}

pub async fn put(client: &Client, bucket: &str, key: &str, path: &Path, headers: Vec<(String, String)>, flow: &Flow) -> Result<()> {
    let size = fs::metadata(path).map_err(at(path))?.len();
    if size <= WHOLE {
        let mut ask = Ask::new(Method::PUT, bucket, key).body(if size == 0 { Body::None } else { Body::File { path: path.into(), from: 0, size } });
        ask.headers = headers;
        return client.send(ask, flow).await.map(drop);
    }
    let part = part_size(size);
    files::in_parts(client, bucket, key, headers, size.div_ceil(part), 4, flow, |id, n| {
        let from = (n - 1) * part;
        let body = Body::File { path: path.into(), from, size: part.min(size - from) };
        let ask = Ask::new(Method::PUT, bucket, key).query("partNumber", n).query("uploadId", id).body(body);
        async move { Ok(client.send(ask, flow).await?.header("etag").to_owned()) }
    })
    .await
}

/// Into a file that is there already. Goes on where it was after a lost connection.
pub async fn fetch(client: &Client, bucket: &str, key: &str, path: &Path, flow: &Flow) -> Result<()> {
    let mut file = std::io::BufWriter::with_capacity(MB as usize, fs::File::create(path).map_err(at(path))?);
    let (mut have, mut etag, mut tries) = (0u64, String::new(), 0);
    loop {
        let mut ask = Ask::get(bucket, key);
        if have > 0 {
            ask = ask.header("range", format!("bytes={have}-")).header("if-match", etag.clone());
        }
        let mut response = client.open(ask, flow).await?;
        if have > 0 && response.status() != 206 {
            return Err(Failure::Lost { message: "The connection was lost.".into() });
        }
        etag = header(response.headers(), "etag").into();
        let mut quiet = 0;
        let failed = loop {
            let piece = tokio::select! {
                piece = response.chunk() => piece,
                _ = tokio::time::sleep(Duration::from_millis(250)) => {
                    quiet += 1;
                    if flow.stop.load(Relaxed) {
                        return Err(Failure::Cancelled);
                    }
                    if quiet > 480 { break "The server stopped answering.".to_owned() }
                    continue;
                }
            };
            quiet = 0;
            match piece {
                Ok(Some(piece)) => {
                    file.write_all(&piece).map_err(at(path))?;
                    have += piece.len() as u64;
                    flow.bytes.fetch_add(piece.len() as u64, Relaxed);
                    if flow.stop.load(Relaxed) {
                        return Err(Failure::Cancelled);
                    }
                }
                Ok(None) => return file.flush().map_err(at(path)),
                Err(e) => break crate::http::explain(e),
            }
        };
        tries += 1;
        if tries > 4 || etag.is_empty() {
            return Err(Failure::Lost { message: format!("The connection was lost. {failed}") });
        }
        tokio::time::sleep(Duration::from_millis(250 << tries)).await;
    }
}

/// Files that systems leave in folders.
fn is_litter(name: &str) -> bool {
    [".DS_Store", "Thumbs.db", "desktop.ini"].contains(&name)
}

/// Files below a folder, with their names from it on, divided by slashes. Links to folders are not followed.
fn walk(folder: &Path, name: &str, into: &mut Vec<(PathBuf, String, u64)>) -> Result<()> {
    let mut all: Vec<_> = fs::read_dir(folder).map_err(at(folder))?.filter_map(|e| e.ok()).collect();
    all.sort_by_key(|e| e.file_name());
    for one in all {
        let path = one.path();
        let own = one.file_name();
        let own = own.to_str().ok_or_else(|| format!("{} has a name that is not text.", path.display()))?;
        let name = format!("{name}{own}");
        // Follows a link to a file. One to nothing is left out.
        let Ok(about) = fs::metadata(&path) else { continue };
        if about.is_dir() && !one.file_type().is_ok_and(|t| t.is_symlink()) {
            walk(&path, &format!("{name}/"), into)?;
        } else if about.is_file() && !is_litter(own) {
            into.push((path, name, about.len()));
        }
    }
    Ok(())
}

pub async fn plan(client: &Client, bucket: &str, prefix: &str, paths: Vec<String>) -> Result<Vec<Sent>> {
    let flow = Flow::default();
    let mut all = Vec::new();
    for path in paths {
        let path = PathBuf::from(path);
        let name = path.file_name().and_then(|n| n.to_str()).ok_or_else(|| format!("{} has no name.", path.display()))?.to_owned();
        let about = fs::metadata(&path).map_err(at(&path))?;
        let (mut found, taken) = (Vec::new(), if about.is_dir() {
            files::below(client, bucket, &format!("{prefix}{name}/"), &flow).await?.into_iter().map(|e| e.key).collect()
        } else {
            let key = format!("{prefix}{name}");
            match files::ask_head(client, bucket, &key, None, &flow).await {
                Ok(_) => HashSet::from([key]),
                Err(e) if files::is_missing(&e) => HashSet::new(),
                Err(e) => return Err(e),
            }
        });
        if about.is_dir() {
            found = super::blocking(move || {
                let mut found = Vec::new();
                walk(&path, &format!("{name}/"), &mut found).map(|()| found)
            })
            .await?;
        } else {
            found.push((path, name, about.len()));
        }
        all.extend(found.into_iter().map(|(path, name, size)| {
            let key = format!("{prefix}{name}");
            Sent { path: path.to_string_lossy().into_owned(), exists: taken.contains(&key), key, size }
        }));
    }
    Ok(all)
}

pub async fn upload(client: &Client, bucket: &str, all: Vec<Sent>, at_once: usize, job: &Job) -> Result<()> {
    stream::iter(all).map(|one| async move {
        job.starts(&one.key);
        put(client, bucket, &one.key, Path::new(&one.path), vec![("content-type".into(), types::of(&one.key).into())], &job.flow).await.map_err(|e| e.about(&one.key))?;
        job.files.fetch_add(1, Relaxed);
        Ok::<_, Failure>(())
    }).buffer_unordered(at_once.clamp(1, 16)).try_collect().await
}

/// A part of a key as the name of a file here. A bucket can have names that a computer does not take, or that would
/// lead out of the folder.
fn safe(part: &str, windows: bool) -> String {
    let odd = |c: char| c == '\0' || c == '/' || (windows && (c.is_control() || "<>:\"\\|?*".contains(c)));
    let mut name: String = part.chars().map(|c| if odd(c) { '_' } else { c }).collect();
    if windows {
        let end = name.trim_end_matches(['.', ' ']).len();
        name.replace_range(end.., &"_".repeat(name.len() - end));
        let stem = name.split('.').next().unwrap_or_default().to_ascii_uppercase();
        let number = |s: &str| s.len() == 4 && s.as_bytes()[3].is_ascii_digit() && (s.starts_with("COM") || s.starts_with("LPT"));
        if ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str()) || number(&stem) {
            name.insert(0, '_');
        }
    }
    if ["", ".", ".."].contains(&name.as_str()) { "_".into() } else { name }
}

/// The path itself, or with a number when it is taken.
fn free(path: &Path, n: u32) -> PathBuf {
    if n < 2 {
        return path.to_owned();
    }
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let dot = name.rfind('.').filter(|at| *at > 0).unwrap_or(name.len());
    path.with_file_name(format!("{} ({n}){}", &name[..dot], &name[dot..]))
}

/// Gives a finished file its name. Nothing that is there is written over.
fn place(file: Temp, path: &Path) -> Result<()> {
    for n in 1.. {
        let path = free(path, n);
        match fs::File::options().write(true).create_new(true).open(&path) {
            Ok(_) => {
                return fs::rename(&file.0, &path).map_err(|e| {
                    // The empty one that held the name.
                    let _ = fs::remove_file(&path);
                    at(&path)(e)
                });
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(at(&path)(e)),
        }
    }
    unreachable!()
}

pub async fn download(client: &Client, bucket: &str, names: Vec<String>, folder: &Path, at_once: usize, job: &Job) -> Result<()> {
    let mut all = Vec::new();
    for name in names {
        let start = name.trim_end_matches('/').rfind('/').map_or(0, |at| at + 1);
        let whole = name.ends_with('/');
        let mut top = folder.join(safe(name[start..].trim_end_matches('/'), cfg!(windows)));
        if whole {
            top = (1..).map(|n| free(&top, n)).find(|p| !p.exists()).unwrap();
            fs::create_dir_all(&top).map_err(at(&top))?;
        }
        for entry in files::expand(client, bucket, std::slice::from_ref(&name), &job.flow).await? {
            let mut path = top.clone();
            if whole {
                path.extend(entry.key[name.len()..].trim_end_matches('/').split('/').filter(|_| entry.key.len() > name.len()).map(|p| safe(p, cfg!(windows))));
            }
            if entry.key.ends_with('/') {
                fs::create_dir_all(&path).map_err(at(&path))?;
            } else {
                all.push((entry.key, path));
            }
        }
    }
    stream::iter(all).map(|(key, path)| async move {
        job.starts(&key);
        let folder = path.parent().unwrap();
        fs::create_dir_all(folder).map_err(at(folder))?;
        let file = Temp::within(folder)?;
        fetch(client, bucket, &key, &file.0, &job.flow).await.map_err(|e| e.about(&key))?;
        place(file, &path)?;
        job.files.fetch_add(1, Relaxed);
        Ok::<_, Failure>(())
    }).buffer_unordered(at_once.clamp(1, 16)).try_collect().await
}

/// The folder of a job. The list comes from `brisa.json`, so it may not lead out of the project.
fn within(root: &str, folder: &str) -> Result<PathBuf> {
    let root = fs::canonicalize(root).map_err(at(Path::new(root)))?;
    let path = root.join(folder);
    let real = fs::canonicalize(&path).map_err(|_| format!("There is no folder {folder} in the project. Is it built?"))?;
    if folder.is_empty() || !real.starts_with(&root) || !real.is_dir() { Err(format!("{folder} is not a folder of the project.").into()) } else { Ok(real) }
}

/// Whether a file is what the bucket has. The tag of a file is its MD5, or for one that was sent in parts, that of
/// theirs. What cannot be told counts as changed.
fn is_same(path: &Path, size: u64, there: &Entry) -> Result<bool> {
    if size != there.size {
        return Ok(false);
    }
    let Some((_, parts)) = there.etag.split_once('-') else { return Ok(sum(path, size.max(1))?.0 == there.etag) };
    let Ok(parts) = parts.parse::<u64>() else { return Ok(false) };
    let mut sizes = vec![part_size(size)];
    sizes.extend([5, 8, 10, 16, 25, 32, 50, 64, 100, 128].map(|n| n * MB));
    let mut tried = Vec::new();
    for part in sizes {
        if size.div_ceil(part) == parts && !tried.contains(&part) {
            tried.push(part);
            if format!("{}-{parts}", sum(path, part)?.1) == there.etag {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

/// The MD5 of a file, and the one of the MD5s of its parts.
fn sum(path: &Path, part: u64) -> Result<(String, String)> {
    let mut file = fs::File::open(path).map_err(at(path))?;
    let (mut whole, mut all) = (Md5::new(), Md5::new());
    let mut buffer = vec![0; 256 * 1024];
    loop {
        let (mut one, mut left) = (Md5::new(), part);
        while left > 0 {
            let most = (buffer.len() as u64).min(left) as usize;
            let n = file.read(&mut buffer[..most]).map_err(at(path))?;
            if n == 0 {
                break;
            }
            whole.update(&buffer[..n]);
            one.update(&buffer[..n]);
            left -= n as u64;
        }
        if left < part {
            all.update(one.finalize());
        }
        if left > 0 {
            return Ok((hex(&whole.finalize()), hex(&all.finalize())));
        }
    }
}

pub async fn compare(client: &Client, bucket: &str, root: &str, job: &Folder) -> Result<(Vec<Change>, u64)> {
    let folder = within(root, &job.folder)?;
    let prefix = job.prefix.clone();
    let there = files::below(client, bucket, &prefix, &Flow::default()).await?;
    super::blocking(move || {
        let mut there: BTreeMap<String, Entry> = there.into_iter().filter(|e| !e.key.ends_with('/')).map(|e| (e.key[prefix.len()..].to_owned(), e)).collect();
        let mut here = Vec::new();
        walk(&folder, "", &mut here)?;
        let (mut changes, mut same) = (Vec::new(), 0);
        for (file, path, size) in here {
            let what = match there.remove(&path) {
                None => What::New,
                Some(entry) if is_same(&file, size, &entry)? => {
                    same += 1;
                    continue;
                }
                Some(_) => What::Changed,
            };
            changes.push(Change { path, what, size });
        }
        changes.extend(there.into_iter().map(|(path, e)| Change { path, what: What::Gone, size: e.size }));
        Ok((changes, same))
    })
    .await
}

/// Whether the name changes with the content, as in `app-B4x9kQ2f.js` or `main.3f2a9c1d.css`.
fn is_hashed(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or_default();
    let Some((stem, _)) = name.rsplit_once('.') else { return false };
    let stem = stem.strip_suffix(".min").unwrap_or(stem);
    stem.char_indices().any(|(i, c)| {
        let end = &stem[i + c.len_utf8()..];
        let digits = end.chars().filter(char::is_ascii_digit).count();
        let mixed = end.chars().any(|c| c.is_ascii_uppercase()) && end.chars().skip(1).any(|c| c.is_ascii_lowercase()) && end.chars().skip(1).any(|c| c.is_ascii_uppercase());
        i > 0 && "-._".contains(c) && (8..=64).contains(&end.len()) && end.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') && !end.contains('-') && (mixed || (digits > 0 && digits < end.len()))
    })
}

pub async fn sync(client: &Client, bucket: &str, root: &str, folder: &Folder, changes: Vec<Change>, at_once: usize, job: &Job) -> Result<()> {
    let place = within(root, &folder.folder)?;
    let (gone, sent): (Vec<_>, Vec<_>) = changes.into_iter().partition(|c| c.what == What::Gone);
    // Pages go last: they name the files that have to be there.
    let (pages, rest): (Vec<_>, Vec<_>) = sent.into_iter().partition(|c| c.path.ends_with(".html") || c.path.ends_with(".htm"));
    for part in [rest, pages] {
        let place = &place;
        stream::iter(part).map(|one| async move {
            let key = format!("{}{}", folder.prefix, one.path);
            job.starts(&one.path);
            let path = place.join(&one.path);
            // The names come from the page. None may lead out.
            if !fs::canonicalize(&path).map_err(at(&path))?.starts_with(place) {
                return Err(Failure::from(format!("{} is not in the folder.", one.path)));
            }
            let mut headers = vec![("content-type".to_owned(), types::of(&one.path).to_owned())];
            match folder.cache.as_str() {
                "" => {}
                "hashed" if is_hashed(&one.path) => headers.push(("cache-control".into(), "public, max-age=31536000, immutable".into())),
                "hashed" => headers.push(("cache-control".into(), "no-cache".into())),
                cache => headers.push(("cache-control".into(), cache.into())),
            }
            put(client, bucket, &key, &path, headers, &job.flow).await.map_err(|e| e.about(&one.path))?;
            job.files.fetch_add(1, Relaxed);
            Ok(())
        }).buffer_unordered(at_once.clamp(1, 16)).try_collect::<Vec<_>>().await?;
    }
    // What came to the folder since then stays.
    let gone: Vec<_> = gone.into_iter().filter(|c| !place.join(&c.path).exists()).map(|c| (format!("{}{}", folder.prefix, c.path), String::new())).collect();
    files::delete(client, bucket, &gone, &job.flow).await?;
    job.files.fetch_add(gone.len() as u64, Relaxed);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_stay_in_the_folder() {
        assert_eq!([safe("..", false), safe("", true), safe("a:b", false)], ["_", "_", "a:b"]);
        assert_eq!([safe("a:b?", true), safe("x. .", true), safe("con.txt", true), safe("com1", true), safe("..\\x", true)], ["a_b_", "x___", "_con.txt", "_com1", ".._x"]);
        assert_eq!([free(Path::new("a/b.txt"), 2), free(Path::new("a/.env"), 3)], [PathBuf::from("a/b (2).txt"), PathBuf::from("a/.env (3)")]);
    }

    #[test]
    fn sync_stays_in_the_project() {
        let root = std::env::temp_dir().join(format!("brisa-s3-within-{}", std::process::id()));
        fs::create_dir_all(root.join("dist")).unwrap();
        let text = root.to_str().unwrap();
        assert!(within(text, "dist").is_ok());
        assert!([".", "..", "dist/../..", "", "/", "/tmp", "nothing"].iter().filter(|f| **f != ".").all(|f| within(text, f).is_err()));
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn knows_names_with_a_hash() {
        assert!(["assets/app-B4x9kQ2f.js", "main.3f2a9c1d.css", "x.3f2a9c1d.min.js", "logo-DiwrgTda.svg"].iter().all(|n| is_hashed(n)));
        assert!(!["index.html", "apple-touch-icon.png", "jquery.min.js", "my-component.js", "report-20241231.pdf", "app"].iter().any(|n| is_hashed(n)));
    }

    #[test]
    fn tells_same_files_apart() {
        let file = Temp::new().unwrap();
        fs::write(&file.0, b"hello").unwrap();
        let there = |etag: &str| Entry { size: 5, etag: etag.into(), ..Entry::default() };
        assert!(is_same(&file.0, 5, &there("5d41402abc4b2a76b9719d911017c592")).unwrap());
        assert!(!is_same(&file.0, 5, &there("x")).unwrap() && !is_same(&file.0, 4, &there("5d41402abc4b2a76b9719d911017c592")).unwrap());
        assert_eq!((part_size(1), part_size(1 << 40) % MB, (1u64 << 40).div_ceil(part_size(1 << 40)) <= 10_000), (16 * MB, 0, true));
    }
}
