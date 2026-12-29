//! Issues on the `issues` branch. Nothing is checked out: files are read from the commit, and a change
//! builds the next commit in an index of its own, so the work tree, the current branch, a local `issues`
//! branch and its worktrees stay as they are.
//!
//! With a remote, the remote's branch is the truth. Every change starts from a fetch and ends with a push,
//! which the remote refuses when someone else pushed first; then it is made again on what they pushed. That
//! is also what gives each issue its own number.

use super::images;
use super::text::{field, index, last_number, number, set_field, slug};
use crate::git::run::{NO_HOOKS, blocking, bytes_with, change_in, full, git, read};
use base64::{Engine, engine::general_purpose::STANDARD};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{
        LazyLock, Mutex, MutexGuard,
        atomic::{AtomicU32, Ordering},
    },
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;

type Result<T> = std::result::Result<T, String>;

const LOCAL: &str = "refs/heads/issues";
const CLOSED: [&str; 3] = ["done", "wontfix", "duplicate"];
const CHANGED: &str = "Someone else changed this issue meanwhile. Nothing was saved.";
const NO_BRANCH: &str = "The issues branch is gone from the remote";
/// An issue is text. What is bigger is not one.
const MOST_BYTES: usize = 512 * 1024;
const TRIES: usize = 6;

const START: [(&str, &str); 5] = [
    ("README.md", include_str!("start/README.md")),
    ("TEMPLATE.md", include_str!("start/TEMPLATE.md")),
    ("INDEX.md", include_str!("start/INDEX.md")),
    ("open/.gitkeep", ""),
    ("closed/.gitkeep", ""),
];

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct File {
    pub path: String,
    pub text: String,
}

#[derive(serde::Serialize, Clone, Debug)]
pub struct Waiting {
    pub key: String,
    pub text: String,
}

#[derive(serde::Serialize, Default, Debug)]
pub struct Issues {
    /// `ready`, `none` without the branch, `norepo` outside a repository.
    pub state: &'static str,
    pub remote: String,
    /// What was read; the caller gives it back to skip `files` while it is the same.
    pub commit: String,
    pub template: String,
    /// Absent when `commit` is the one the caller has.
    pub files: Option<Vec<File>>,
    pub waiting: Vec<Waiting>,
    /// Those sent since Brisa started, by the key they waited under.
    pub sent: HashMap<String, String>,
    /// Why the last fetch failed, or empty.
    pub offline: String,
    /// When it was last fetched, in milliseconds.
    pub read: Option<u64>,
}

#[derive(serde::Serialize, Debug)]
pub struct Created {
    /// Absent when it waits to be sent.
    pub path: Option<String>,
    pub key: String,
    /// The number that was free before the fetch, when it was not anymore after it.
    pub taken: Option<String>,
}

#[derive(Default, Clone)]
struct Seen {
    offline: String,
    read: Option<u64>,
    sent: HashMap<String, String>,
}

static SEEN: LazyLock<Mutex<HashMap<String, Seen>>> = LazyLock::new(Default::default);

fn seen<T>(root: &str, change: impl FnOnce(&mut Seen) -> T) -> T {
    let mut all = SEEN.lock().unwrap_or_else(|e| e.into_inner());
    change(all.entry(root.to_owned()).or_default())
}

/// One change at a time in this process. Others are told apart by the push.
fn turn() -> MutexGuard<'static, ()> {
    static TURN: Mutex<()> = Mutex::new(());
    TURN.lock().unwrap_or_else(|e| e.into_inner())
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

/// `origin`, or the only other one. Empty without a remote.
fn remote(root: &str) -> String {
    let all = git(root, &["remote"]).unwrap_or_default();
    all.lines().find(|r| *r == "origin").or(all.lines().next()).unwrap_or_default().to_owned()
}

fn tracking(remote: &str) -> String {
    if remote.is_empty() { LOCAL.into() } else { format!("refs/remotes/{remote}/issues") }
}

fn tip(root: &str, reference: &str) -> Option<String> {
    let commit = git(root, &["rev-parse", "--verify", "-q", &format!("{reference}^{{commit}}")])?;
    Some(commit.trim().to_owned())
}

/// Brings the branch up to date. In the `background` nothing may open a window to ask for a password.
/// The branch missing there is no error.
fn fetch(root: &str, remote: &str, background: bool) -> Result<()> {
    if remote.is_empty() {
        return Ok(());
    }
    let there = tracking(remote);
    let mut envs = vec![("LC_ALL", "C")];
    if background {
        envs.extend([("SSH_ASKPASS_REQUIRE", "never"), ("GIT_ASKPASS", "true"), ("GCM_INTERACTIVE", "never")]);
    }
    let refspec = format!("+{LOCAL}:{there}");
    let hooks: &[&str] = if background { &NO_HOOKS } else { &[] };
    let said = full(root, &[hooks, &["fetch", "--no-tags", "--no-write-fetch-head", remote, &refspec]].concat(), &envs);
    let said = match said {
        Err(e) if e.contains("couldn't find remote ref") => {
            change_in(root, &["update-ref", "-d", &there], None, None).map(|_| ())
        }
        said => said.map(|_| ()),
    };
    seen(root, |s| match &said {
        Ok(()) => (s.offline, s.read) = (String::new(), Some(now())),
        Err(e) => s.offline = e.clone(),
    });
    said
}

/// Path and blob of every file in the commit.
fn tree(root: &str, commit: &str) -> Result<Vec<(String, String)>> {
    let list = read(root, &["ls-tree", "-r", "-z", "--full-tree", commit])?;
    Ok(list
        .split_terminator('\0')
        .filter_map(|line| {
            let (about, path) = line.split_once('\t')?;
            Some((path.to_owned(), about.split(' ').nth(2)?.to_owned()))
        })
        .collect())
}

/// The texts of these blobs, in one go. `None` for one that is too big.
fn texts(root: &str, blobs: &[&str]) -> Result<Vec<Option<String>>> {
    let asked = blobs.join("\n") + "\n";
    let out = bytes_with(root, &["cat-file", "--batch"], asked.into_bytes())?;
    let mut rest = &out[..];
    let mut found = Vec::with_capacity(blobs.len());
    for _ in blobs {
        let end = rest.iter().position(|b| *b == b'\n').ok_or("git cat-file stopped early")?;
        let header = String::from_utf8_lossy(&rest[..end]);
        let size: usize = header.rsplit(' ').next().and_then(|n| n.parse().ok()).ok_or("git cat-file: no such blob")?;
        let body = rest.get(end + 1..end + 1 + size).ok_or("git cat-file stopped early")?;
        found.push((size <= MOST_BYTES).then(|| String::from_utf8_lossy(body).into_owned()));
        rest = rest.get(end + 2 + size..).unwrap_or_default();
    }
    Ok(found)
}

fn is_issue(path: &str) -> bool {
    path.split_once('/').is_some_and(|(dir, name)| {
        ["open", "closed"].contains(&dir) && !name.contains('/') && name.ends_with(".md") && number(name).is_some()
    })
}

fn text_of(root: &str, files: &[(String, String)], path: &str) -> Result<Option<String>> {
    match files.iter().find(|(name, _)| name == path) {
        Some((_, blob)) => Ok(texts(root, &[blob])?.pop().flatten()),
        None => Ok(None),
    }
}

/// Commits on top of `parent` (or as a first commit) and moves the branch there. A path without a text is
/// removed. `Ok(None)`: someone else was first, so it has to be made again.
fn commit(root: &str, remote: &str, parent: Option<&str>, files: &[(&str, Option<&[u8]>)], message: &str) -> Result<Option<String>> {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let own = std::env::temp_dir().join(format!("brisa-issues-{}-{}-{}", std::process::id(), now(), NEXT.fetch_add(1, Ordering::Relaxed)));
    let made = (|| {
        let in_own = |args: &[&str], input: Option<&[u8]>| change_in(root, args, input, Some(&own));
        match parent {
            Some(parent) => in_own(&["read-tree", parent], None)?,
            None => in_own(&["read-tree", "--empty"], None)?,
        };
        // Lines of `update-index --index-info`; mode 0 removes. Paths are relative to the repository's top.
        let mut lines = String::new();
        for (path, text) in files {
            match text {
                Some(text) => {
                    let blob = change_in(root, &["hash-object", "-w", "--stdin"], Some(text), None)?;
                    lines += &format!("100644 {}\t{path}\0", blob.trim());
                }
                None => lines += &format!("0 {}\t{path}\0", "0".repeat(parent.map_or(40, str::len))),
            }
        }
        in_own(&["update-index", "-z", "--index-info"], Some(lines.as_bytes()))?;
        let tree = in_own(&["write-tree"], None)?;
        let mut args = vec!["commit-tree", tree.trim(), "-m", message];
        if let Some(parent) = parent {
            args.extend(["-p", parent]);
        }
        change_in(root, &args, None, None)
    })();
    let _ = fs::remove_file(&own);
    let commit = made?.trim().to_owned();
    let zero = "0".repeat(commit.len());

    if remote.is_empty() {
        let worktrees = git(root, &["worktree", "list", "--porcelain"]).unwrap_or_default();
        if worktrees.lines().any(|line| line == format!("branch {LOCAL}")) {
            return Err("The issues branch is checked out in a folder. Switch it to another branch there first.".into());
        }
        let moved = change_in(root, &["update-ref", LOCAL, &commit, parent.unwrap_or(&zero)], None, None);
        return match moved {
            Ok(_) => Ok(Some(commit)),
            Err(_) if tip(root, LOCAL).as_deref() != parent => Ok(None),
            Err(e) => Err(e),
        };
    }
    // The hooks of the project are about its code.
    let pushed = full(root, &["push", "--no-verify", remote, &format!("{commit}:{LOCAL}")], &[]);
    let there = tracking(remote);
    if let Err(e) = pushed {
        fetch(root, remote, false)?;
        return match tip(root, &there) {
            // It arrived, only the answer did not.
            Some(tip) if tip == commit => Ok(Some(commit)),
            tip if tip.as_deref() != parent => Ok(None),
            _ => Err(e),
        };
    }
    change_in(root, &["update-ref", &there, &commit], None, None)?;
    Ok(Some(commit))
}

fn next(root: &str, commit: &str) -> Result<(u32, Vec<(String, String)>, Option<String>)> {
    let files = tree(root, commit)?;
    let index = text_of(root, &files, "INDEX.md")?;
    let last = files.iter().filter(|(path, _)| is_issue(path)).filter_map(|(path, _)| number(path)).max().unwrap_or(0);
    Ok((last.max(last_number(index.as_deref().unwrap_or_default())) + 1, files, index))
}

/// The images `text` links that are kept here and not in the commit yet.
fn added(kept: &Path, files: &[(String, String)], text: &str) -> Vec<(String, Vec<u8>)> {
    images::linked(text)
        .into_iter()
        .filter_map(|name| {
            let path = format!("{}{name}", images::FOLDER);
            if files.iter().any(|(there, _)| *there == path) {
                return None;
            }
            Some((path, fs::read(kept.join(name)).ok()?))
        })
        .collect()
}

/// Files a new issue on what the remote has now. With `once`, not again when it is there already: a waiting
/// one can have been sent by another window, or just before Brisa was closed.
fn file(kept: &Path, root: &str, remote: &str, text: &str, once: bool) -> Result<String> {
    for _ in 0..TRIES {
        let parent = tip(root, &tracking(remote)).ok_or(NO_BRANCH)?;
        let (id, files, table) = next(root, &parent)?;
        if once {
            let list: Vec<_> = files.iter().filter(|(path, _)| is_issue(path)).collect();
            let blobs: Vec<&str> = list.iter().map(|(_, blob)| blob.as_str()).collect();
            let plain = |text: &str| set_field(text, "id", "");
            let same = texts(root, &blobs)?.iter().position(|t| t.as_deref().is_some_and(|t| plain(t) == plain(text)));
            if let Some(at) = same {
                return Ok(list[at].0.clone());
            }
        }
        let id = format!("{id:04}");
        let text = set_field(text, "id", &id);
        let summary = field(&text, "summary");
        let path = format!("open/{id}-{}.md", slug(&summary));
        let table = table.map(|table| index(&table, &text, None));
        let mut changes = vec![(path.as_str(), Some(text.as_bytes()))];
        if let Some(table) = &table {
            changes.push(("INDEX.md", Some(table.as_bytes())));
        }
        let pictures = added(kept, &files, &text);
        changes.extend(pictures.iter().map(|(path, bytes)| (path.as_str(), Some(bytes.as_slice()))));
        if commit(root, remote, Some(&parent), &changes, &format!("File {id}: {summary}"))?.is_some() {
            return Ok(path);
        }
    }
    Err("Others are changing the issues at the same time. Try again.".into())
}

/// The waiting issues of a project, in the app's data: a clone deleted by mistake does not take them along.
fn waiting_folder(base: &Path, root: &str) -> PathBuf {
    base.join(crate::recovery::hash(root))
}

fn waiting(base: &Path, root: &str) -> Vec<Waiting> {
    let mut found: Vec<Waiting> = fs::read_dir(waiting_folder(base, root))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let key = entry.file_name().to_str()?.strip_suffix(".md")?.to_owned();
            Some(Waiting { key, text: fs::read_to_string(entry.path()).ok()? })
        })
        .collect();
    found.sort_by(|a, b| a.key.cmp(&b.key));
    found
}

/// Where added images wait, beside the waiting issues.
fn image_folder(base: &Path, root: &str) -> PathBuf {
    waiting_folder(base, root).join("images")
}

/// Only names this file makes.
fn waiting_file(base: &Path, root: &str, key: &str) -> Result<PathBuf> {
    if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("No such issue".into());
    }
    Ok(waiting_folder(base, root).join(format!("{key}.md")))
}

fn keep(base: &Path, root: &str, text: &str) -> Result<String> {
    let key = format!("{}-{}", now(), std::process::id());
    let to = waiting_file(base, root, &key)?;
    let made = fs::create_dir_all(waiting_folder(base, root))
        .and_then(|()| fs::write(to.with_extension("tmp"), text))
        .and_then(|()| fs::rename(to.with_extension("tmp"), &to));
    made.map_err(|e| format!("Could not keep the issue: {e}"))?;
    Ok(key)
}

/// After a fetch.
fn send(base: &Path, root: &str, remote: &str) -> Result<()> {
    for Waiting { key, text } in waiting(base, root) {
        let path = file(&image_folder(base, root), root, remote, &text, true)?;
        fs::remove_file(waiting_file(base, root, &key)?).map_err(|e| e.to_string())?;
        seen(root, |s| s.sent.insert(key, path));
    }
    Ok(())
}

pub fn read_now(base: &Path, root: &str, fetching: bool, known: &str) -> Result<Issues> {
    if git(root, &["rev-parse", "--git-dir"]).is_none() {
        return Ok(Issues { state: "norepo", ..Default::default() });
    }
    let remote = remote(root);
    if fetching {
        let _turn = turn();
        // Both say so in the answer.
        if fetch(root, &remote, true).is_ok()
            && tip(root, &tracking(&remote)).is_some()
            && let Err(e) = send(base, root, &remote)
        {
            seen(root, |s| s.offline = e);
        }
    }
    let Seen { offline, read, sent } = seen(root, |s| s.clone());
    let mut found = Issues { state: "none", waiting: waiting(base, root), remote, sent, offline, read, ..Default::default() };
    let Some(commit) = tip(root, &tracking(&found.remote)) else { return Ok(found) };
    found.state = "ready";
    if commit != known {
        let mut files = tree(root, &commit)?;
        files.retain(|(path, _)| is_issue(path) || path == "TEMPLATE.md");
        let blobs: Vec<&str> = files.iter().map(|(_, blob)| blob.as_str()).collect();
        let texts = if blobs.is_empty() { Vec::new() } else { texts(root, &blobs)? };
        let mut list = Vec::new();
        for ((path, _), text) in files.into_iter().zip(texts) {
            match text {
                Some(text) if path == "TEMPLATE.md" => found.template = text,
                Some(text) => list.push(File { path, text }),
                None => {}
            }
        }
        if found.template.is_empty() {
            found.template = START[1].1.into();
        }
        found.files = Some(list);
    }
    found.commit = commit;
    Ok(found)
}

pub fn init_now(root: &str) -> Result<()> {
    let _turn = turn();
    let remote = remote(root);
    fetch(root, &remote, false)?;
    if tip(root, &tracking(&remote)).is_some() {
        return Ok(());
    }
    // Made here once and never pushed.
    if !remote.is_empty() && tip(root, LOCAL).is_some() {
        full(root, &["push", "--no-verify", &remote, &format!("{LOCAL}:{LOCAL}")], &[])?;
        return fetch(root, &remote, false);
    }
    let files = START.map(|(path, text)| (path, Some(text.as_bytes())));
    // `None`: someone else created it at the same time, which is as good.
    commit(root, &remote, None, &files, "Start the issues branch").map(|_| ())
}

pub fn create_now(base: &Path, root: &str, text: &str) -> Result<Created> {
    let _turn = turn();
    let remote = remote(root);
    let expected = match tip(root, &tracking(&remote)) {
        Some(tip) => next(root, &tip)?.0,
        None => return Err(NO_BRANCH.into()),
    };
    if fetch(root, &remote, false).is_err() {
        return Ok(Created { path: None, key: keep(base, root, text)?, taken: None });
    }
    let path = file(&image_folder(base, root), root, &remote, text, false)?;
    let taken = (number(&path) != Some(expected)).then(|| format!("{expected:04}"));
    Ok(Created { path: Some(path), key: String::new(), taken })
}

pub fn update_now(base: &Path, root: &str, path: &str, before: &str, text: &str) -> Result<String> {
    if !is_issue(path) {
        return Err(format!("Not an issue: {path}"));
    }
    let _turn = turn();
    let remote = remote(root);
    let status = field(text, "status");
    let mut text = text.to_owned();
    if status != field(before, "status") {
        if status == "in-progress" && field(&text, "assignee").is_empty() {
            let me = git(root, &["config", "user.name"]).unwrap_or_default();
            text = set_field(&text, "assignee", me.trim());
        } else if status == "open" {
            text = set_field(&text, "assignee", "");
        }
    }
    let name = path.split_once('/').map(|(_, name)| name).unwrap_or_default();
    let to = format!("{}/{name}", if CLOSED.contains(&status.as_str()) { "closed" } else { "open" });
    let id = field(&text, "id");
    let message = if status == field(before, "status") { format!("Edit {id}") } else { format!("Set {id} to {status}") };
    for _ in 0..TRIES {
        fetch(root, &remote, false)?;
        let parent = tip(root, &tracking(&remote)).ok_or(NO_BRANCH)?;
        let files = tree(root, &parent)?;
        if text_of(root, &files, path)?.as_deref() != Some(before) {
            return Err(CHANGED.into());
        }
        if to != path && files.iter().any(|(path, _)| *path == to) {
            return Err(format!("{to} exists already"));
        }
        let table = text_of(root, &files, "INDEX.md")?.map(|table| index(&table, &text, Some(before)));
        let mut changes = vec![(to.as_str(), Some(text.as_bytes()))];
        if to != path {
            changes.push((path, None));
        }
        if let Some(table) = &table {
            changes.push(("INDEX.md", Some(table.as_bytes())));
        }
        let pictures = added(&image_folder(base, root), &files, &text);
        changes.extend(pictures.iter().map(|(path, bytes)| (path.as_str(), Some(bytes.as_slice()))));
        if commit(root, &remote, Some(&parent), &changes, &message)?.is_some() {
            return Ok(to);
        }
    }
    Err("Others are changing the issues at the same time. Try again.".into())
}

pub fn image_add_now(base: &Path, root: &str, name: &str, bytes: &[u8]) -> Result<String> {
    let folder = image_folder(base, root);
    let texts: Vec<String> = waiting(base, root).into_iter().map(|w| w.text).collect();
    images::prune(&folder, &texts);
    images::keep(&folder, name, bytes)
}

/// One that was added here, or else the one on the branch.
pub fn image_now(base: &Path, root: &str, name: &str) -> Result<Vec<u8>> {
    if !images::valid(name) {
        return Err(format!("Not an image: {name}"));
    }
    if let Ok(bytes) = fs::read(image_folder(base, root).join(name)) {
        return Ok(bytes);
    }
    let commit = tip(root, &tracking(&remote(root))).ok_or(NO_BRANCH)?;
    bytes_with(root, &["cat-file", "blob", &format!("{commit}:{}{name}", images::FOLDER)], Vec::new())
}

pub fn send_now(base: &Path, root: &str) -> Result<()> {
    let _turn = turn();
    let remote = remote(root);
    fetch(root, &remote, false)?;
    send(base, root, &remote)
}

pub fn discard_now(base: &Path, root: &str, key: &str) -> Result<()> {
    let _turn = turn();
    fs::remove_file(waiting_file(base, root, key)?).map_err(|e| e.to_string())
}

fn base(app: &tauri::AppHandle) -> Result<PathBuf> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("issues-waiting"))
}

#[tauri::command]
pub async fn issues_read(app: tauri::AppHandle, root: String, fetch: bool, known: String) -> Result<Issues> {
    let base = base(&app)?;
    blocking(move || read_now(&base, &root, fetch, &known)).await
}

#[tauri::command]
pub async fn issues_init(root: String) -> Result<()> {
    blocking(move || init_now(&root)).await
}

#[tauri::command]
pub async fn issues_create(app: tauri::AppHandle, root: String, text: String) -> Result<Created> {
    let base = base(&app)?;
    blocking(move || create_now(&base, &root, &text)).await
}

#[tauri::command]
pub async fn issues_update(app: tauri::AppHandle, root: String, path: String, before: String, text: String) -> Result<String> {
    let base = base(&app)?;
    blocking(move || update_now(&base, &root, &path, &before, &text)).await
}

#[tauri::command]
pub async fn issues_send(app: tauri::AppHandle, root: String) -> Result<()> {
    let base = base(&app)?;
    blocking(move || send_now(&base, &root)).await
}

#[tauri::command]
pub async fn issues_discard(app: tauri::AppHandle, root: String, key: String) -> Result<()> {
    let base = base(&app)?;
    blocking(move || discard_now(&base, &root, &key)).await
}

/// `data` is the image in base64. Answers its name in `images/`.
#[tauri::command]
pub async fn issues_image_add(app: tauri::AppHandle, root: String, name: String, data: String) -> Result<String> {
    let base = base(&app)?;
    blocking(move || image_add_now(&base, &root, &name, &STANDARD.decode(data).map_err(|e| e.to_string())?)).await
}

#[tauri::command]
pub async fn issues_image(app: tauri::AppHandle, root: String, name: String) -> Result<tauri::ipc::Response> {
    let base = base(&app)?;
    blocking(move || image_now(&base, &root, &name).map(tauri::ipc::Response::new)).await
}
