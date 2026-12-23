//! Zips open in a card. A file in one is `<zip>/<entry>`, and the commands of files.rs work on it as on any
//! other. Every change stays in memory as a step that can be undone, until the zip is saved.
//! See docs/archives-editing.md.
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs::{self, File},
    io::{BufReader, Read, Write},
    path::{Component, Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard, OnceLock},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager};

type Result<T> = std::result::Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Files added to a zip at once wait in memory, so there is an end to them.
const ADD_LIMIT: u64 = 500_000_000;
/// What unpacks to more than this is not read into memory.
const READ_LIMIT: u64 = 500_000_000;
const STEPS: usize = 1000;
/// The text held by the steps, after which the oldest are forgotten.
const STEP_BYTES: usize = 256_000_000;

/// What a path in a zip has: nothing is unpacked until it is read.
#[derive(Clone)]
enum Node {
    Dir,
    /// An entry of the zip as it was opened.
    Entry { index: usize, size: u64, crc: u32 },
    Memory { bytes: Arc<Vec<u8>>, mode: Option<u32> },
}

impl PartialEq for Node {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Node::Dir, Node::Dir) => true,
            (Node::Entry { index: a, .. }, Node::Entry { index: b, .. }) => a == b,
            (Node::Memory { bytes: a, .. }, Node::Memory { bytes: b, .. }) => Arc::ptr_eq(a, b) || a == b,
            _ => false,
        }
    }
}

impl Node {
    fn size(&self) -> u64 {
        match self {
            Node::Dir => 0,
            Node::Entry { size, .. } => *size,
            Node::Memory { bytes, .. } => bytes.len() as u64,
        }
    }
}

/// By path in the zip, without a slash at the end. Every folder is there, named by the zip or not.
type Files = BTreeMap<String, Node>;

struct Change {
    label: String,
    /// The file it is about.
    path: Option<String>,
    renames: Vec<(String, String)>,
    delta: Vec<(String, Option<Node>, Option<Node>)>,
}

struct Open {
    path: PathBuf,
    /// The zip as it was opened. It stays readable after a save, which puts a new file in its place,
    /// so steps from before the save can still be undone.
    base: zip::ZipArchive<BufReader<File>>,
    handle: File,
    handle_stamp: String,
    /// Of the file on disk, when opened or last saved.
    stamp: String,
    files: Files,
    saved: Files,
    past: Vec<Change>,
    future: Vec<Change>,
    /// How many cards show it.
    cards: usize,
    /// Where a copy of unsaved changes goes.
    draft: Option<PathBuf>,
    /// Held once this Brisa keeps that copy. The system lets go of it however Brisa ends.
    draft_lock: Option<File>,
}

/// How long after a change the copy is made, at the least.
const DRAFT_AFTER: Duration = Duration::from_secs(5);

/// The zips whose copy is about to be made, and how long the next one waits.
static DRAFTS: Mutex<BTreeMap<PathBuf, (bool, Duration)>> = Mutex::new(BTreeMap::new());

static OPEN: Mutex<BTreeMap<PathBuf, Arc<Mutex<Open>>>> = Mutex::new(BTreeMap::new());
static APP: OnceLock<AppHandle> = OnceLock::new();

pub fn setup(app: &AppHandle) {
    let _ = APP.set(app.clone());
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Tells the card that something in its zip changed.
fn notify(zip: &Path) {
    if let Some(app) = APP.get() {
        let _ = app.emit("zip-changed", zip.to_string_lossy());
        draft_soon(zip);
    }
}

/// Copies the unsaved changes a little later, once for all that change until then.
fn draft_soon(zip: &Path) {
    let mut drafts = lock(&DRAFTS);
    let (waiting, wait) = drafts.entry(zip.into()).or_insert((false, DRAFT_AFTER));
    if std::mem::replace(waiting, true) {
        return;
    }
    let (zip, wait) = (zip.to_path_buf(), *wait);
    std::thread::spawn(move || {
        std::thread::sleep(wait);
        if let Some(it) = lock(&DRAFTS).get_mut(&zip) {
            it.0 = false;
        }
        let Some(found) = lock(&OPEN).get(&zip).cloned() else { return };
        let started = Instant::now();
        if let Err(e) = lock(&found).keep() {
            eprintln!("{}: its unsaved changes could not be copied: {e}", zip.display());
        }
        // A large zip takes a while to write, so it is written less often.
        if let Some(it) = lock(&DRAFTS).get_mut(&zip) {
            it.1 = DRAFT_AFTER.max(started.elapsed() * 10);
        }
    });
}

fn stamp(meta: fs::Metadata) -> Result<String> {
    let modified = meta.modified().map_err(err)?;
    let since = modified.duration_since(std::time::UNIX_EPOCH).map_err(err)?;
    Ok(format!("{}:{}", meta.len(), since.as_nanos()))
}

fn stamp_of(path: &Path) -> Result<String> {
    stamp(fs::metadata(path).map_err(err)?)
}

/// An entry's name as a path in the zip: `./a//b/` is `a/b`.
fn key_of(name: &str) -> String {
    let parts: Vec<&str> = name.split('/').filter(|p| !p.is_empty() && *p != ".").collect();
    parts.join("/")
}

fn parent(key: &str) -> Option<&str> {
    key.rfind('/').map(|at| &key[..at])
}

fn last(key: &str) -> &str {
    key.rfind('/').map_or(key, |at| &key[at + 1..])
}

/// Whether `key` is `folder` or in it. Everything is in the top folder, "".
fn within(key: &str, folder: &str) -> bool {
    folder.is_empty() || key == folder || key.strip_prefix(folder).is_some_and(|rest| rest.starts_with('/'))
}

fn add_parents(files: &mut Files, key: &str) -> Result<()> {
    let mut at = key;
    while let Some(folder) = parent(at) {
        match files.get(folder) {
            Some(Node::Dir) => return Ok(()),
            Some(_) => return Err(format!("{folder} is both a file and a folder in this zip")),
            None => files.insert(folder.into(), Node::Dir),
        };
        at = folder;
    }
    Ok(())
}

fn keys_in(files: &Files, folder: &str) -> Vec<String> {
    files.keys().filter(|key| within(key, folder)).cloned().collect()
}

fn capped(from: impl Read, limit: u64) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    from.take(limit + 1).read_to_end(&mut bytes).map_err(err)?;
    if bytes.len() as u64 > limit {
        return Err(format!("File is larger than {} MB", limit / 1_000_000));
    }
    Ok(bytes)
}

fn crc(bytes: &[u8]) -> u32 {
    let mut crc = flate2::Crc::new();
    crc.update(bytes);
    crc.sum()
}

fn load(path: &Path) -> Result<Open> {
    // Before the reading, so that a change during it shows.
    let file = File::open(path).map_err(err)?;
    let handle = file.try_clone().map_err(err)?;
    let stamp = stamp(handle.metadata().map_err(err)?)?;
    let mut base = zip::ZipArchive::new(BufReader::new(file)).map_err(err)?;
    let mut files = Files::new();
    for index in 0..base.len() {
        let entry = base.by_index_raw(index).map_err(err)?;
        let key = key_of(&entry.name().map_err(err)?);
        if key.is_empty() {
            continue;
        }
        let node = if entry.is_dir() {
            Node::Dir
        } else {
            Node::Entry { index, size: entry.size(), crc: entry.crc32() }
        };
        add_parents(&mut files, &key)?;
        if let Some(old) = files.insert(key.clone(), node.clone())
            && (old != Node::Dir || node != Node::Dir)
        {
            return Err(format!("{key} is in this zip twice"));
        }
    }
    Ok(Open {
        path: path.into(),
        base,
        handle,
        handle_stamp: stamp.clone(),
        stamp,
        saved: files.clone(),
        files,
        past: vec![],
        future: vec![],
        cards: 0,
        draft: None,
        draft_lock: None,
    })
}

impl Open {
    fn key(&self, key: &str) -> String {
        self.path.join(key).to_string_lossy().into_owned()
    }

    /// Another program may write into the very file that is open here, which leaves nothing to rely on.
    fn check_base(&self) -> Result<()> {
        if stamp(self.handle.metadata().map_err(err)?)? != self.handle_stamp {
            return Err(format!("{} was overwritten by another program. Close it and open it again", self.path.display()));
        }
        Ok(())
    }

    fn read(&mut self, key: &str, limit: u64) -> Result<Vec<u8>> {
        match self.files.get(key).cloned() {
            None => Err(format!("{key} is not in the zip")),
            Some(node) => self.read_node(&node, limit),
        }
    }

    fn read_node(&mut self, node: &Node, limit: u64) -> Result<Vec<u8>> {
        match node {
            Node::Dir => Err("This is a folder".into()),
            Node::Memory { bytes, .. } => capped(bytes.as_slice(), limit),
            Node::Entry { index, .. } => {
                self.check_base()?;
                if self.base.by_index_raw(*index).map_err(err)?.encrypted() {
                    return Err("This file is encrypted".into());
                }
                capped(self.base.by_index(*index).map_err(err)?, limit)
            }
        }
    }

    /// The bytes as a node: the zip's own entry when they are the same as what was saved there.
    fn node(&self, key: &str, bytes: Vec<u8>) -> Node {
        if let Some(entry @ Node::Entry { size, crc: sum, .. }) = self.saved.get(key)
            && *size == bytes.len() as u64
            && *sum == crc(&bytes)
        {
            return entry.clone();
        }
        let mode = match self.files.get(key) {
            Some(Node::Memory { mode, .. }) => *mode,
            _ => None,
        };
        Node::Memory { bytes: Arc::new(bytes), mode }
    }

    /// Runs a change as one step. What fails halfway leaves everything as it was.
    fn step(&mut self, label: String, path: Option<String>, renames: Vec<(String, String)>, run: impl FnOnce(&mut Files) -> Result<()>) -> Result<()> {
        let before = self.files.clone();
        if let Err(e) = run(&mut self.files) {
            self.files = before;
            return Err(e);
        }
        let mut delta: Vec<_> = before
            .iter()
            .filter(|(key, node)| self.files.get(*key) != Some(node))
            .map(|(key, node)| (key.clone(), Some(node.clone()), self.files.get(key).cloned()))
            .collect();
        let added = self.files.iter().filter(|(key, _)| !before.contains_key(*key));
        delta.extend(added.map(|(key, node)| (key.clone(), None, Some(node.clone()))));
        if delta.is_empty() {
            return Ok(());
        }
        self.future.clear();
        self.past.push(Change { label, path, renames, delta });
        self.forget_old_steps();
        Ok(())
    }

    fn forget_old_steps(&mut self) {
        let weight = |change: &Change| -> usize {
            let held = change.delta.iter().filter_map(|(_, _, after)| match after {
                Some(Node::Memory { bytes, .. }) => Some(bytes.len()),
                _ => None,
            });
            held.sum()
        };
        let mut total = 0;
        let mut kept = 0;
        for change in self.past.iter().rev() {
            total += weight(change);
            if kept == STEPS || (kept > 0 && total > STEP_BYTES) {
                break;
            }
            kept += 1;
        }
        self.past.drain(..self.past.len() - kept);
    }

    /// Takes a step back or forward.
    fn go(&mut self, back: bool) -> Option<Step> {
        let change = if back { self.past.pop() } else { self.future.pop() }?;
        for (key, before, after) in &change.delta {
            match if back { before } else { after } {
                Some(node) => self.files.insert(key.clone(), node.clone()),
                None => self.files.remove(key),
            };
        }
        let mut renames: Vec<_> = change.renames.iter().map(|(from, to)| (self.key(from), self.key(to))).collect();
        if back {
            renames = renames.into_iter().rev().map(|(from, to)| (to, from)).collect();
        }
        let path = change.path.as_ref().filter(|key| matches!(self.files.get(*key), Some(Node::Entry { .. } | Node::Memory { .. })));
        let step = Step { label: change.label.clone(), path: path.map(|key| self.key(key)), renames };
        if back { &mut self.future } else { &mut self.past }.push(change);
        Some(step)
    }

    /// Paths that differ from the saved zip.
    fn differing(&self) -> Vec<&String> {
        let changed = self.files.iter().filter(|(key, node)| self.saved.get(*key) != Some(node)).map(|(key, _)| key);
        changed.chain(self.saved.keys().filter(|key| !self.files.contains_key(*key))).collect()
    }

    /// Files that differ from the saved zip. A moved file is one change, not a new one and a missing one.
    /// A new or removed folder counts when no file tells about it.
    fn changes(&self) -> usize {
        let differing = self.differing();
        let node = |key: &String| self.files.get(key).or(self.saved.get(key));
        let files: Vec<&String> = differing.iter().copied().filter(|key| node(key) != Some(&Node::Dir)).collect();
        // Only what is still an entry of the zip is known to be the same file cheaply.
        let gone: HashSet<usize> = files
            .iter()
            .filter(|key| !self.files.contains_key(**key))
            .filter_map(|key| match self.saved.get(*key) {
                Some(Node::Entry { index, .. }) => Some(*index),
                _ => None,
            })
            .collect();
        let moved = files.iter().filter(|key| !self.saved.contains_key(**key)).filter(|key| match self.files.get(**key) {
            Some(Node::Entry { index, .. }) => gone.contains(index),
            _ => false,
        });
        let count = files.len() - moved.count();
        if count == 0 { differing.len() } else { count }
    }

    /// Writes the zip to `to`: next to it first, then moved over it, so that a failure leaves what was there.
    fn write(&mut self, to: &Path) -> Result<()> {
        self.check_base()?;
        let mut temp = to.as_os_str().to_owned();
        temp.push(".brisa-tmp");
        let temp = PathBuf::from(temp);
        let done = self.write_to(&temp).and_then(|_| {
            if let Ok(meta) = fs::metadata(&self.path) {
                let _ = fs::set_permissions(&temp, meta.permissions());
            }
            fs::rename(&temp, to).map_err(err)
        });
        if done.is_err() {
            let _ = fs::remove_file(&temp);
        }
        done
    }

    /// Entries keep their place and, when not edited, their packed bytes: some formats (epub) care.
    fn write_to(&mut self, temp: &Path) -> Result<()> {
        let mut out = zip::ZipWriter::new(File::create(temp).map_err(err)?);
        out.set_raw_comment(self.base.comment().into()).map_err(err)?;
        let mut left = self.files.clone();
        let deflated = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for index in 0..self.base.len() {
            let entry = self.base.by_index_raw(index).map_err(err)?;
            let name = entry.name().map_err(err)?.into_owned();
            let key = key_of(&name);
            match left.get(&key).cloned() {
                Some(Node::Dir) if entry.is_dir() => {
                    out.raw_copy_file(entry).map_err(err)?;
                    left.remove(&key);
                }
                Some(Node::Entry { index: same, .. }) if same == index => {
                    out.raw_copy_file(entry).map_err(err)?;
                    left.remove(&key);
                }
                Some(Node::Memory { bytes, mode }) if !entry.is_dir() => {
                    let mut options = deflated;
                    if entry.compression() == zip::CompressionMethod::Stored {
                        options = options.compression_method(zip::CompressionMethod::Stored);
                    }
                    if let Some(mode) = mode.or(entry.unix_mode()) {
                        options = options.unix_permissions(mode & 0o777);
                    }
                    drop(entry);
                    out.start_file(name, options).map_err(err)?;
                    out.write_all(&bytes).map_err(err)?;
                    left.remove(&key);
                }
                _ => {}
            }
        }
        // What was added or moved. A folder needs an entry only when nothing in it names it.
        let holding: HashSet<String> = self.files.keys().filter_map(|key| parent(key)).map(String::from).collect();
        for (key, node) in left {
            match node {
                Node::Dir if holding.contains(&key) => {}
                Node::Dir => out.add_directory(format!("{key}/"), deflated).map_err(err)?,
                Node::Entry { index, .. } => {
                    let entry = self.base.by_index_raw(index).map_err(err)?;
                    out.raw_copy_file_rename(entry, key).map_err(err)?;
                }
                Node::Memory { bytes, mode } => {
                    let options = mode.map_or(deflated, |mode| deflated.unix_permissions(mode & 0o777));
                    out.start_file(key, options).map_err(err)?;
                    out.write_all(&bytes).map_err(err)?;
                }
            }
        }
        // Some network drives cannot do this: the write itself went well.
        let _ = out.finish().map_err(err)?.sync_all();
        Ok(())
    }

    fn save(&mut self) -> Result<()> {
        // A link stays a link: what it points to is written.
        let real = fs::canonicalize(&self.path).unwrap_or(self.path.clone());
        if stamp_of(&real).is_ok_and(|now| now != self.stamp) {
            return Err("The zip changed on disk. Use Save as Copy to keep your version, or close it without saving to see the new one".into());
        }
        self.write(&real)?;
        self.saved = self.files.clone();
        self.stamp = stamp_of(&real)?;
        Ok(())
    }

    /// Whether the copy is this Brisa's to read and write. Not while another one has changes in the same zip.
    fn owns_draft(&mut self) -> bool {
        if self.draft_lock.is_none()
            && let Some(draft) = &self.draft
        {
            let _ = fs::create_dir_all(draft.parent().unwrap_or(draft));
            let file = File::create(draft.with_extension("lock"));
            self.draft_lock = file.ok().filter(|file| file.try_lock().is_ok());
        }
        self.draft_lock.is_some()
    }

    /// Copies the unsaved changes for after a crash, or deletes the copy when there are none.
    fn keep(&mut self) -> Result<()> {
        let Some(draft) = self.draft.clone() else { return Ok(()) };
        if self.changes() > 0 {
            return if self.owns_draft() { self.write(&draft) } else { Ok(()) };
        }
        if self.draft_lock.is_some() && draft.exists() {
            fs::remove_file(&draft).map_err(err)?;
        }
        Ok(())
    }

    /// The changes of an earlier session, from the copy that was kept of them.
    fn restore(&mut self, draft: &Path) -> Result<()> {
        let mut kept = load(draft)?;
        let mut files = Files::new();
        for (key, node) in kept.files.clone() {
            let node = match (&node, self.saved.get(&key)) {
                (Node::Dir, _) => Node::Dir,
                // Not read, as it is the same. This also takes encrypted files along.
                (Node::Entry { size, crc, .. }, Some(entry @ Node::Entry { size: old, crc: sum, .. })) if size == old && crc == sum => entry.clone(),
                _ => Node::Memory { bytes: Arc::new(kept.read_node(&node, READ_LIMIT)?), mode: None },
            };
            files.insert(key, node);
        }
        self.step("Restore unsaved changes".into(), None, vec![], |all| {
            *all = files;
            Ok(())
        })
    }
}

/// The open zip that a path lies in, and where in it: "" for the zip itself.
fn find(path: &Path) -> Option<(Arc<Mutex<Open>>, String)> {
    let open = lock(&OPEN);
    if open.is_empty() {
        return None;
    }
    let (zip, found) = path.ancestors().find_map(|at| open.get_key_value(at))?;
    let mut parts = Vec::new();
    for part in path.strip_prefix(zip).ok()?.components() {
        match part {
            Component::Normal(name) => parts.push(name.to_string_lossy().into_owned()),
            _ => return None,
        }
    }
    Some((found.clone(), parts.join("/")))
}

/// Whether a path is a file or folder in an open zip.
pub fn has(path: &Path) -> bool {
    find(path).is_some()
}

/// `Some(true)` for a folder, `Some(false)` for a file, `None` for nothing. The zip itself is a file on disk,
/// which is not answered here.
pub fn kind(path: &Path) -> Option<Option<bool>> {
    let (zip, key) = find(path).filter(|(_, key)| !key.is_empty())?;
    Some(lock(&zip).files.get(&key).map(|node| *node == Node::Dir))
}

/// The names in a folder of a zip, and which of them are folders.
pub fn names(path: &Path) -> Option<Vec<(String, bool)>> {
    let (zip, key) = find(path)?;
    let zip = lock(&zip);
    let children = zip.files.iter().filter(|(at, _)| parent(at).unwrap_or("") == key);
    Some(children.map(|(at, node)| (last(at).to_string(), *node == Node::Dir)).collect())
}

pub fn read(path: &Path, limit: u64) -> Option<Result<Vec<u8>>> {
    let (zip, key) = find(path).filter(|(_, key)| !key.is_empty())?;
    Some(lock(&zip).read(&key, limit))
}

/// The files of a zip that are at most `limit` bytes, by path in it.
pub fn list(root: &Path, limit: u64) -> Option<Vec<String>> {
    let (zip, _) = find(root).filter(|(_, key)| key.is_empty())?;
    let zip = lock(&zip);
    Some(zip.files.iter().filter(|(_, node)| **node != Node::Dir && node.size() <= limit).map(|(key, _)| key.clone()).collect())
}

/// Refuses to move or delete an open zip, or a folder with one, while it has unsaved changes.
pub fn check_saved(path: &Path) -> Result<()> {
    let open: Vec<_> = lock(&OPEN).iter().filter(|(zip, _)| zip.starts_with(path)).map(|(_, open)| open.clone()).collect();
    match open.iter().map(|zip| lock(zip)).find(|zip| zip.changes() > 0) {
        Some(zip) => Err(format!("{} has unsaved changes. Save or close it first", zip.path.file_name().unwrap_or_default().to_string_lossy())),
        None => Ok(()),
    }
}

fn changing(path: &Path, run: impl FnOnce(&mut Open, String) -> Result<()>) -> Option<Result<()>> {
    let (zip, key) = find(path).filter(|(_, key)| !key.is_empty())?;
    let mut zip = lock(&zip);
    let done = run(&mut zip, key);
    if done.is_ok() {
        notify(&zip.path);
    }
    Some(done)
}

pub fn write(path: &Path, content: String) -> Option<Result<()>> {
    changing(path, |zip, key| {
        let node = zip.node(&key, content.into_bytes());
        zip.step(format!("Edit {}", last(&key)), Some(key.clone()), vec![], |files| {
            add_parents(files, &key)?;
            files.insert(key, node);
            Ok(())
        })
    })
}

pub fn create(path: &Path, dir: bool) -> Option<Result<()>> {
    changing(path, |zip, key| {
        let node = if dir { Node::Dir } else { Node::Memory { bytes: Arc::default(), mode: None } };
        zip.step(format!("Create {}", last(&key)), None, vec![], |files| {
            add_parents(files, &key)?;
            files.insert(key, node);
            Ok(())
        })
    })
}

pub fn remove(path: &Path) -> Option<Result<()>> {
    changing(path, |zip, key| {
        zip.step(format!("Delete {}", last(&key)), Some(key.clone()), vec![], |files| {
            files.retain(|at, _| !within(at, &key));
            Ok(())
        })
    })
}

/// Takes `from` and everything in it to `to`. A taken destination is replaced.
fn shift(files: &mut Files, from: &str, to: &str) -> Result<()> {
    if within(to, from) {
        return Err(format!("{from} cannot move into itself"));
    }
    let mut moved = Vec::new();
    for key in keys_in(files, from) {
        if let Some(node) = files.remove(&key) {
            moved.push((format!("{to}{}", &key[from.len()..]), node));
        }
    }
    if moved.is_empty() {
        return Err(format!("{from} is not in the zip"));
    }
    files.retain(|at, _| !within(at, to));
    add_parents(files, to)?;
    files.extend(moved);
    Ok(())
}

/// Moves inside one zip, as one step. `merged` are folders that such a move leaves, when they are empty by then.
pub fn relocate(root: &Path, verb: &str, moves: &[(PathBuf, PathBuf)], merged: &[String]) -> Option<Result<()>> {
    let (zip, _) = find(root)?;
    let mut zip = lock(&zip);
    let base = zip.path.clone();
    let key = |path: &Path| -> Result<String> {
        let inside = path.strip_prefix(&base).ok().filter(|p| p.components().all(|c| matches!(c, Component::Normal(_))));
        let inside = inside.ok_or_else(|| format!("{} is not inside the zip", path.display()))?;
        let parts: Vec<_> = inside.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
        Ok(parts.join("/"))
    };
    let mut run = || -> Result<()> {
        let pairs = moves.iter().map(|(from, to)| Ok((key(from)?, key(to)?))).collect::<Result<Vec<_>>>()?;
        let emptied = merged.iter().map(|path| key(Path::new(path))).collect::<Result<Vec<_>>>()?;
        let label = match pairs.as_slice() {
            [] => return Ok(()),
            [(from, _)] => format!("{verb} {}", last(from)),
            many => format!("{verb} {} items", many.len()),
        };
        zip.step(label, None, pairs.clone(), |files| {
            for (from, to) in &pairs {
                shift(files, from, to)?;
            }
            for folder in emptied.iter().rev() {
                if keys_in(files, folder).len() == 1 {
                    files.remove(folder);
                }
            }
            Ok(())
        })
    };
    let done = run();
    if done.is_ok() {
        notify(&base);
    }
    Some(done)
}

/// A file or folder from anywhere, read into memory: its paths below `from`, "" being itself.
fn gather(from: &Path, below: &str, budget: &mut u64, out: &mut Vec<(String, Node)>) -> Result<()> {
    let at = if below.is_empty() { from.to_path_buf() } else { from.join(below) };
    let child = |name: &str| if below.is_empty() { name.to_string() } else { format!("{below}/{name}") };
    let too_large = || format!("More than {} MB to add at once", ADD_LIMIT / 1_000_000);
    let folder = kind(&at).unwrap_or_else(|| fs::metadata(&at).ok().map(|meta| meta.is_dir()));
    if folder.ok_or_else(|| format!("{} no longer exists", at.display()))? {
        out.push((below.into(), Node::Dir));
        let inside = match names(&at) {
            Some(found) => found.into_iter().map(|(name, _)| name).collect(),
            None => {
                let entries = fs::read_dir(&at).map_err(err)?;
                entries.map(|e| Ok(e.map_err(err)?.file_name().to_string_lossy().into_owned())).collect::<Result<Vec<_>>>()?
            }
        };
        for name in inside {
            gather(from, &child(&name), budget, out)?;
        }
        return Ok(());
    }
    let (bytes, mode) = match read(&at, *budget) {
        Some(bytes) => (bytes?, None),
        None => {
            let meta = fs::metadata(&at).map_err(err)?;
            if !meta.is_file() {
                return Err(format!("{} is not a regular file", at.display()));
            }
            if meta.len() > *budget {
                return Err(too_large());
            }
            #[cfg(unix)]
            let mode = Some(std::os::unix::fs::PermissionsExt::mode(&meta.permissions()));
            #[cfg(not(unix))]
            let mode = None;
            (capped(File::open(&at).map_err(err)?, *budget)?, mode)
        }
    };
    *budget = budget.checked_sub(bytes.len() as u64).ok_or_else(too_large)?;
    out.push((below.into(), Node::Memory { bytes: Arc::new(bytes), mode }));
    Ok(())
}

/// Copies from anywhere into a zip, as one step. A taken destination is replaced.
pub fn copy_in(root: &Path, verb: &str, copies: &[(PathBuf, PathBuf)]) -> Option<Result<()>> {
    find(root)?;
    // Read first: the sources may be in this very zip.
    let mut budget = ADD_LIMIT;
    let mut read = Vec::new();
    for (from, to) in copies {
        let mut found = Vec::new();
        if let Err(e) = gather(from, "", &mut budget, &mut found) {
            return Some(Err(e));
        }
        read.push((to, found));
    }
    let (zip, _) = find(root)?;
    let mut zip = lock(&zip);
    let base = zip.path.clone();
    let done = (|| {
        let mut nodes = Vec::new();
        for (to, found) in read {
            let to = to.strip_prefix(&base).map_err(err)?.to_string_lossy().replace('\\', "/");
            nodes.push((to, found));
        }
        let label = match nodes.as_slice() {
            [] => return Ok(()),
            [(to, _)] => format!("{verb} {}", last(to)),
            many => format!("{verb} {} items", many.len()),
        };
        zip.step(label, None, vec![], |files| {
            for (to, found) in nodes {
                files.retain(|at, _| !within(at, &to));
                add_parents(files, &to)?;
                files.extend(found.into_iter().map(|(below, node)| (if below.is_empty() { to.clone() } else { format!("{to}/{below}") }, node)));
            }
            Ok(())
        })
    })();
    if done.is_ok() {
        notify(&base);
    }
    Some(done)
}

/// Copies a file or folder of a zip to a place on disk that is free.
pub fn copy_out(from: &Path, to: &Path) -> Option<Result<()>> {
    find(from).filter(|(_, key)| !key.is_empty())?;
    let run = || -> Result<()> {
        let mut found = Vec::new();
        gather(from, "", &mut ADD_LIMIT.clone(), &mut found)?;
        // An entry's name can be anything, and this is the one place where it becomes a real path.
        let safe = |below: &str| Path::new(below).components().all(|part| matches!(part, Component::Normal(_)));
        if let Some((name, _)) = found.iter().find(|(below, _)| !safe(below)) {
            return Err(format!("{name} is not a safe file name"));
        }
        for (below, node) in found {
            let at = if below.is_empty() { to.to_path_buf() } else { to.join(below) };
            match node {
                Node::Memory { bytes, .. } => fs::write(at, bytes.as_slice()),
                _ => fs::create_dir(at),
            }
            .map_err(err)?;
        }
        Ok(())
    };
    Some(run())
}

fn draft_file(app: &AppHandle, zip: &Path) -> Result<PathBuf> {
    let folder = app.path().app_data_dir().map_err(err)?.join("zip-drafts");
    let name: String = Sha256::digest(zip.to_string_lossy().as_bytes()).iter().map(|b| format!("{b:02x}")).collect();
    Ok(folder.join(format!("{name}.zip")))
}

/// Brisa is quitting: zips with unsaved changes are kept as they are, for the next time they are opened.
pub fn keep_drafts(app: &AppHandle) {
    let open: Vec<_> = lock(&OPEN).values().cloned().collect();
    for zip in open {
        let mut zip = lock(&zip);
        // Written now also when another Brisa has the copy: it is the last chance.
        let kept = if zip.changes() == 0 || zip.owns_draft() {
            zip.keep()
        } else {
            draft_file(app, &zip.path).and_then(|draft| zip.write(&draft))
        };
        if let Err(e) = kept {
            eprintln!("{}: its unsaved changes could not be kept: {e}", zip.path.display());
        }
    }
}

#[derive(serde::Serialize)]
pub struct Step {
    label: String,
    path: Option<String>,
    /// As they are after the step.
    renames: Vec<(String, String)>,
}

#[derive(serde::Serialize)]
pub struct State {
    /// What Undo and Redo would do.
    undo: Option<String>,
    redo: Option<String>,
    changes: usize,
    files: usize,
    /// Of all files, unpacked.
    size: u64,
}

fn opened(zip: &str) -> Result<Arc<Mutex<Open>>> {
    lock(&OPEN).get(Path::new(zip)).cloned().ok_or_else(|| format!("{zip} is not open"))
}

fn open(zip: &str, draft: Option<PathBuf>) -> Result<()> {
    // One at a time: two that open the same zip would both reach for its copy.
    static ONE: Mutex<()> = Mutex::new(());
    let _one = lock(&ONE);
    let path = PathBuf::from(zip);
    let found = lock(&OPEN).get(&path).cloned();
    if let Some(found) = found {
        lock(&found).cards += 1;
        return Ok(());
    }
    let mut found = load(&path)?;
    found.cards = 1;
    found.draft = draft;
    // The copy stays until these changes are saved or let go: Brisa may crash again.
    if let Some(draft) = found.draft.clone().filter(|draft| draft.exists())
        && found.owns_draft()
    {
        found.restore(&draft).map_err(|e| format!("The unsaved changes kept in {} could not be read: {e}", draft.display()))?;
    }
    lock(&OPEN).insert(path, Arc::new(Mutex::new(found)));
    Ok(())
}

/// Opens a zip for a card.
#[tauri::command]
pub async fn zip_open(zip: String, app: AppHandle) -> Result<()> {
    crate::git::run::blocking(move || {
        let draft = draft_file(&app, Path::new(&zip)).ok();
        open(&zip, draft)
    })
    .await
}

/// A card of the zip is gone. Unsaved changes stay, for when it is opened again.
#[tauri::command]
pub async fn zip_close(zip: String) {
    let mut open = lock(&OPEN);
    let path = Path::new(&zip);
    let Some(found) = open.get(path).cloned() else { return };
    let mut found = lock(&found);
    found.cards = found.cards.saturating_sub(1);
    if found.cards == 0 && found.changes() == 0 {
        let _ = found.keep();
        open.remove(path);
    }
}

fn state(zip: &str) -> Result<State> {
    let found = opened(zip)?;
    let mut found = lock(&found);
    // Changed by another program: with nothing of ours to lose, the new one is shown.
    if stamp_of(&found.path).is_ok_and(|now| now != found.stamp)
        && found.changes() == 0
        && let Ok(mut next) = load(&found.path)
    {
        next.cards = found.cards;
        next.draft = found.draft.take();
        next.draft_lock = found.draft_lock.take();
        *found = next;
        notify(&found.path);
    }
    let label = |changes: &[Change]| changes.last().map(|change| change.label.clone());
    let files = found.files.values().filter(|node| **node != Node::Dir);
    Ok(State {
        undo: label(&found.past),
        redo: label(&found.future),
        changes: found.changes(),
        files: files.clone().count(),
        size: files.map(Node::size).sum(),
    })
}

#[tauri::command]
pub async fn zip_state(zip: String) -> Result<State> {
    crate::git::run::blocking(move || state(&zip)).await
}

fn go(zip: &str, back: bool) -> Result<Option<Step>> {
    let found = opened(zip)?;
    let step = lock(&found).go(back);
    notify(Path::new(zip));
    Ok(step)
}

#[tauri::command]
pub async fn zip_undo(zip: String) -> Result<Option<Step>> {
    go(&zip, true)
}

#[tauri::command]
pub async fn zip_redo(zip: String) -> Result<Option<Step>> {
    go(&zip, false)
}

fn save(zip: &str, to: Option<String>) -> Result<()> {
    let to = to.filter(|to| Path::new(to) != Path::new(zip));
    if let Some(to) = &to {
        if has(Path::new(to)) {
            return Err(format!("{to} is open. Close it first"));
        }
        let found = opened(zip)?;
        return lock(&found).write(Path::new(to));
    }
    let found = opened(zip)?;
    let mut held = lock(&found);
    held.save()?;
    let _ = held.keep();
    drop(held);
    notify(Path::new(zip));
    Ok(())
}

/// Writes the changes into the zip. With `to`, writes a copy there and leaves the zip and its changes as they are.
#[tauri::command]
pub async fn zip_save(zip: String, to: Option<String>) -> Result<()> {
    crate::git::run::blocking(move || save(&zip, to)).await
}

/// Forgets the changes that were not saved.
#[tauri::command]
pub async fn zip_discard(zip: String) -> Result<()> {
    let found = opened(&zip)?;
    let mut found = lock(&found);
    found.files = found.saved.clone();
    found.past.clear();
    found.future.clear();
    let _ = found.keep();
    drop(found);
    notify(Path::new(&zip));
    Ok(())
}

/// Files that differ from the saved zip, as `git_status` names them.
#[tauri::command]
pub async fn zip_status(zip: String) -> Result<HashMap<String, &'static str>> {
    let found = opened(&zip)?;
    let found = lock(&found);
    let there = found.differing().into_iter().filter(|key| found.files.contains_key(*key));
    Ok(there.map(|key| (found.key(key), if found.saved.contains_key(key) { "modified" } else { "added" })).collect())
}

#[cfg(test)]
#[path = "zips_tests.rs"]
mod tests;
