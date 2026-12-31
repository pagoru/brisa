use crate::zips;
use std::{collections::HashMap, fs, path::Path, sync::Mutex};
use tauri::{AppHandle, Emitter, State, ipc::Response};

type Result<T> = std::result::Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(serde::Serialize)]
pub struct Entry {
    name: String,
    path: String,
    dir: bool,
}

/// One directory level, folders first. The tree loads children on demand.
#[tauri::command]
pub async fn read_dir(path: String) -> Result<Vec<Entry>> {
    if let Some(found) = zips::names(Path::new(&path)) {
        let entry = |(name, dir): (String, bool)| Entry { path: format!("{path}/{name}"), name, dir };
        let mut entries: Vec<Entry> = found.into_iter().map(entry).collect();
        entries.sort_by_key(|e| (!e.dir, e.name.to_lowercase()));
        return Ok(entries);
    }
    let mut entries: Vec<Entry> = fs::read_dir(path)
        .map_err(err)?
        .filter_map(|e| e.ok())
        .map(|e| Entry {
            name: e.file_name().to_string_lossy().into_owned(),
            path: e.path().to_string_lossy().into_owned(),
            dir: e.path().is_dir(),
        })
        .filter(|e| !matches!(e.name.as_str(), ".git" | ".idea" | ".brisa" | ".DS_Store"))
        .collect();
    entries.sort_by_key(|e| (!e.dir, e.name.to_lowercase()));
    Ok(entries)
}

#[tauri::command]
pub async fn read_file(path: String) -> Result<String> {
    let bytes = match zips::read(Path::new(&path), 20_000_000) {
        Some(found) => found?,
        None => {
            if fs::metadata(&path).map_err(err)?.len() > 20_000_000 {
                return Err("File is larger than 20 MB".into());
            }
            fs::read(path).map_err(err)?
        }
    };
    String::from_utf8(bytes).map_err(|_| "Not a UTF-8 text file".into())
}

#[tauri::command]
pub async fn read_bytes(path: String) -> Result<Response> {
    if let Some(found) = zips::read(Path::new(&path), 100_000_000) {
        return found.map(Response::new);
    }
    fs::read(path).map(Response::new).map_err(err)
}

#[tauri::command]
pub async fn write_file(path: String, content: String, expected: Option<String>) -> Result<()> {
    let changed = || format!("{path} changed meanwhile, so it was not written.");
    if zips::has(Path::new(&path)) {
        if let Some(expected) = &expected {
            if read_file(path.clone()).await? != *expected {
                return Err(changed());
            }
        }
        return zips::write(Path::new(&path), content).unwrap_or(Ok(()));
    }
    match write_expecting(Path::new(&path), &content, expected.as_deref()) {
        Err(e) if e.kind() == std::io::ErrorKind::InvalidData => Err(changed()),
        done => done.map_err(err),
    }
}

/// The text of a file that is about to be written again, or nothing if there is no such file. One that is there but cannot
/// be read, as a text in another encoding, is an error: written as if it was empty, all it had would be lost.
pub fn read_to_change(path: &Path) -> Result<Option<String>> {
    match fs::read(path) {
        Ok(bytes) => String::from_utf8(bytes).map(Some).map_err(|_| format!("{} is not a UTF-8 text file, so it was not changed.", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{} cannot be read, so it was not changed: {e}", path.display())),
    }
}

/// A text with some of its lines changed by `edit`, and the rest as it was: also how its lines end.
pub fn with_lines(text: &str, edit: impl FnOnce(&mut Vec<String>)) -> String {
    let end = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut lines: Vec<String> = text.lines().map(str::to_owned).collect();
    edit(&mut lines);
    lines.join(end) + end
}

/// Writes a file of the user. A full disk or a power cut leaves the old text or the new one, never a part.
/// Waits until the disk itself has it, since the recovery copy is deleted right after.
pub fn write_synced(path: &Path, content: &str) -> std::io::Result<()> {
    write_expecting(path, content, None)
}

/// As `write_synced`, but `InvalidData` when the file no longer has the `expected` text.
fn write_expecting(path: &Path, content: &str, expected: Option<&str>) -> std::io::Result<()> {
    if expected.is_some() {
        still(path, expected)?;
    }
    // A link stays a link: what it points to is written.
    let Ok(real) = fs::canonicalize(path) else { return fill(path, content.as_bytes()) };
    let meta = fs::metadata(&real)?;
    if !meta.is_file() {
        return fill(path, content.as_bytes());
    }
    // Moving a new file into place would also work on one that may not be written.
    drop(fs::OpenOptions::new().write(true).open(&real)?);
    match swap(&real, &meta, content.as_bytes(), expected) {
        Ok(true) => Ok(()),
        Err(e) if matches!(e.kind(), std::io::ErrorKind::StorageFull | std::io::ErrorKind::QuotaExceeded) => Err(e),
        Err(e) if e.kind() == std::io::ErrorKind::InvalidData => Err(e),
        // The folder may not allow new files, or something holds on to this one.
        _ => {
            let old = fs::read(&real)?;
            still(&real, expected)?;
            fill(&real, content.as_bytes()).inspect_err(|_| _ = fill(&real, &old))
        }
    }
}

fn still(path: &Path, expected: Option<&str>) -> std::io::Result<()> {
    match expected {
        Some(text) if fs::read(path)? != text.as_bytes() => Err(std::io::ErrorKind::InvalidData.into()),
        _ => Ok(()),
    }
}

fn fill(path: &Path, content: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut file = fs::File::create(path)?;
    file.write_all(content)?;
    // Some network drives cannot do this: the write itself went well.
    let _ = file.sync_all();
    Ok(())
}

/// Writes a new file beside `path` and moves it over. `false` when it would not be the same file to others: it
/// has more names, or another owner.
#[cfg_attr(not(unix), allow(unused_variables))]
fn swap(path: &Path, meta: &fs::Metadata, content: &[u8], expected: Option<&str>) -> std::io::Result<bool> {
    static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    #[cfg(unix)]
    use std::os::unix::fs::MetadataExt;
    #[cfg(unix)]
    if meta.nlink() > 1 {
        return Ok(false);
    }
    let id = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let temp = path.with_file_name(format!(".brisa-{}-{id}.tmp", std::process::id()));
    let write = || {
        // A copy first: it brings the permissions, and on macOS and Windows also tags and attributes.
        fs::copy(path, &temp)?;
        #[cfg(unix)]
        {
            let new = fs::metadata(&temp)?;
            if (new.uid(), new.gid()) != (meta.uid(), meta.gid()) {
                return Ok(false);
            }
        }
        fill(&temp, content)?;
        // As late as it can be: what is slow is over.
        still(path, expected)?;
        fs::rename(&temp, path)?;
        Ok(true)
    };
    let done = write();
    if !matches!(done, Ok(true)) {
        let _ = fs::remove_file(&temp);
    }
    // The folder has to reach the disk too, or a power cut could bring the old name back.
    #[cfg(unix)]
    if let Some(Ok(folder)) = path.parent().map(fs::File::open) {
        let _ = folder.sync_all();
    }
    done
}

/// Whether there is a folder (`true`), a file (`false`) or nothing at a path, on disk or in an open zip.
fn kind(path: &Path) -> Option<bool> {
    zips::kind(path).unwrap_or_else(|| path.symlink_metadata().ok().map(|meta| meta.is_dir()))
}

/// The paths in a folder, on disk or in an open zip.
fn children(path: &Path) -> Vec<std::path::PathBuf> {
    match zips::names(path) {
        Some(found) => found.into_iter().map(|(name, _)| path.join(name)).collect(),
        None => fs::read_dir(path).map(|dir| dir.flatten().map(|e| e.path()).collect()).unwrap_or_default(),
    }
}

/// Only something inside the project, never the project itself.
fn inside(root: &str, path: &str) -> bool {
    use std::path::Component::ParentDir;
    let (root, path) = (Path::new(root), Path::new(path));
    path != root && path.starts_with(root) && !path.components().any(|c| c == ParentDir)
}

/// Moves a file, or a folder with everything in it, to the system's Trash.
#[tauri::command]
pub async fn trash_path(root: String, path: String) -> Result<()> {
    trash_inside(&root, &path)
}

fn trash_inside(root: &str, path: &str) -> Result<()> {
    if !inside(root, path) {
        return Err(format!("{path} is not inside the project"));
    }
    // A zip has no Trash: there, deleting is a step to undo.
    if let Some(done) = zips::remove(Path::new(path)) {
        return done;
    }
    zips::check_saved(Path::new(path))?;
    to_trash(Path::new(path))
}

pub fn to_trash(path: &Path) -> Result<()> {
    #[allow(unused_mut)]
    let mut context = trash::TrashContext::default();
    // The default asks Finder to do it, which needs a permission to control Finder.
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        context.set_delete_method(DeleteMethod::NsFileManager);
    }
    context.delete(path).map_err(err)
}

/// A name that is one plain path component.
fn valid_name(name: &str) -> Result<()> {
    if matches!(name, "" | "." | "..") || name.contains(['/', '\\']) {
        return Err(format!("\"{name}\" is not a valid name"));
    }
    Ok(())
}

/// Creates an empty file or a folder named `name` in `folder`, and returns its path.
#[tauri::command]
pub async fn create_path(root: String, folder: String, name: String, dir: bool) -> Result<String> {
    let folder = Path::new(&folder);
    if folder != Path::new(&root) && !inside(&root, &folder.to_string_lossy()) {
        return Err(format!("{} is not inside the project", folder.display()));
    }
    valid_name(&name)?;
    let to = folder.join(&name);
    if kind(&to).is_some() {
        return Err(format!("{name} already exists"));
    }
    if let Some(done) = zips::create(&to, dir) {
        return done.map(|_| to.to_string_lossy().into_owned());
    }
    if dir {
        fs::create_dir(&to)
    } else {
        fs::write(&to, "")
    }
    .map_err(err)?;
    Ok(to.to_string_lossy().into_owned())
}

/// Copies on disk, or from an open zip to disk.
fn copy_to_disk(from: &Path, to: &Path) -> Result<()> {
    zips::copy_out(from, to).unwrap_or_else(|| copy_all(from, to).map_err(err))
}

/// Links in a folder stay links: following them copies a `node_modules` of pnpm or Deno many times over, or
/// without end. What was picked itself is copied, also through a link.
fn copy_all(from: &Path, to: &Path) -> std::io::Result<()> {
    if from.is_dir() {
        fs::create_dir(to)?;
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            let (from, to) = (entry.path(), to.join(entry.file_name()));
            if !(entry.file_type()?.is_symlink() && link(&from, &to).is_ok()) {
                copy_all(&from, &to)?;
            }
        }
        Ok(())
    } else {
        fs::copy(from, to).map(|_| ())
    }
}

#[cfg(unix)]
fn link(from: &Path, to: &Path) -> std::io::Result<()> {
    std::os::unix::fs::symlink(fs::read_link(from)?, to)
}

/// Refused without a right that few users have. The content is copied then.
#[cfg(windows)]
fn link(from: &Path, to: &Path) -> std::io::Result<()> {
    let there = fs::read_link(from)?;
    if from.is_dir() { std::os::windows::fs::symlink_dir(there, to) } else { std::os::windows::fs::symlink_file(there, to) }
}

/// `name copy.ext`, `name copy 2.ext`...: the first free name for a copy of `from` inside `folder`.
fn free_copy(from: &Path, folder: &Path) -> Option<std::path::PathBuf> {
    let stem = from.file_stem()?.to_string_lossy().into_owned();
    let ext = if kind(from) == Some(true) || from.is_dir() { None } else { from.extension() };
    let mut n = 1;
    loop {
        let tag = if n == 1 { " copy".to_string() } else { format!(" copy {n}") };
        let name = match ext {
            Some(ext) => format!("{stem}{tag}.{}", ext.to_string_lossy()),
            None => format!("{stem}{tag}"),
        };
        let to = folder.join(name);
        if kind(&to).is_none() {
            return Some(to);
        }
        n += 1;
    }
}

/// Copies a file or folder next to itself as `name copy.ext`, and returns the new path.
#[tauri::command]
pub async fn duplicate_path(root: String, path: String) -> Result<String> {
    if !inside(&root, &path) {
        return Err(format!("{path} is not inside the project"));
    }
    let from = Path::new(&path);
    let to = from
        .parent()
        .and_then(|folder| free_copy(from, folder))
        .ok_or_else(|| format!("{path} cannot be duplicated"))?;
    match zips::copy_in(&to, "Duplicate", &[(from.into(), to.clone())]) {
        Some(done) => done?,
        None => copy_all(from, &to).map_err(err)?,
    }
    Ok(to.to_string_lossy().into_owned())
}

/// Shows a file in the system's file manager, or opens a folder in it.
#[tauri::command]
pub async fn reveal_path(path: String) -> Result<()> {
    use crate::spawn::command;
    let p = Path::new(&path);
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = command("open");
        if !p.is_dir() {
            c.arg("-R");
        }
        c.arg(p);
        c
    };
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = command("explorer");
        if p.is_dir() {
            c.arg(p)
        } else {
            c.arg(format!("/select,{}", p.display()))
        };
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = command("xdg-open");
        c.arg(if p.is_dir() {
            p
        } else {
            p.parent().unwrap_or(p)
        });
        c
    };
    let mut child = cmd.spawn().map_err(err)?;
    // Waited for, or it would stay in the list of processes for as long as Brisa runs.
    std::thread::spawn(move || child.wait());
    Ok(())
}

/// Renames a file or folder where it is, and returns its new path. What git tracks is renamed
/// in git too, so it shows as a rename and keeps its history.
/// One file or folder going to a new path. `exists` marks a taken destination, `replace` that it is trashed first.
#[derive(serde::Serialize, serde::Deserialize)]
pub struct Move {
    from: String,
    to: String,
    #[serde(default)]
    exists: bool,
    #[serde(default)]
    replace: bool,
}

#[derive(serde::Serialize)]
pub struct MovePlan {
    /// Folders that meet a folder of the same name are merged, so their contents are listed one by one.
    moves: Vec<Move>,
    /// The source folders that are left empty by such a merge.
    merged: Vec<String>,
    /// How many files the move touches, for asking before a big one.
    files: u64,
}

fn count_files(path: &Path) -> u64 {
    match kind(path) {
        Some(true) => children(path).iter().map(|child| count_files(child)).sum(),
        _ => 1,
    }
}

fn plan_into(from: &Path, to: &Path, plan: &mut MovePlan) {
    let taken = kind(to);
    if kind(from) != Some(true) || taken != Some(true) {
        plan.moves.push(Move {
            from: from.to_string_lossy().into_owned(),
            to: to.to_string_lossy().into_owned(),
            exists: taken.is_some(),
            replace: false,
        });
        return;
    }
    plan.merged.push(from.to_string_lossy().into_owned());
    for child in children(from) {
        if let Some(name) = child.file_name() {
            plan_into(&child, &to.join(name), plan);
        }
    }
}

/// What moving `paths` into `folder` would do, without doing it.
#[tauri::command]
pub async fn plan_move(root: String, paths: Vec<String>, folder: String) -> Result<MovePlan> {
    crate::git::run::blocking(move || {
        let target = Path::new(&folder);
        if target != Path::new(&root) && !inside(&root, &folder) {
            return Err(format!("{folder} is not inside the project"));
        }
        let mut plan = MovePlan { moves: vec![], merged: vec![], files: 0 };
        for path in &paths {
            if !inside(&root, path) {
                return Err(format!("{path} is not inside the project"));
            }
            let from = Path::new(path);
            let Some(name) = from.file_name() else { continue };
            if target.starts_with(from) {
                return Err(format!("{} cannot move into itself", name.to_string_lossy()));
            }
            if from.parent() == Some(target) {
                continue;
            }
            plan.files += count_files(from);
            plan_into(from, &target.join(name), &mut plan);
        }
        Ok(plan)
    })
    .await
}

type Pairs = Vec<(std::path::PathBuf, std::path::PathBuf)>;

/// Moves or copies inside an open zip, as one step to undo.
fn in_zip(root: &str, moves: &[Move], run: impl FnOnce(&Pairs) -> Option<Result<()>>) -> Result<()> {
    for m in moves {
        if !inside(root, &m.to) {
            return Err(format!("{} is not inside the project", m.to));
        }
        if m.from == m.to || Path::new(&m.to).starts_with(&m.from) {
            return Err(format!("{} cannot go onto itself", m.to));
        }
        if !m.replace && kind(Path::new(&m.to)).is_some() {
            return Err(format!("{} already exists", m.to));
        }
    }
    let pairs = moves.iter().map(|m| (m.from.clone().into(), m.to.clone().into())).collect();
    run(&pairs).unwrap_or_else(|| Err("The zip is not open".into()))
}

/// Moves each `from` to its `to`. What git tracks goes by `git mv`, so the index follows.
#[tauri::command]
pub async fn move_paths(root: String, moves: Vec<Move>, merged: Vec<String>) -> Result<()> {
    crate::git::run::blocking(move || {
        if zips::has(Path::new(&root)) {
            return in_zip(&root, &moves, |pairs| zips::relocate(Path::new(&root), "Move", pairs, &merged));
        }
        for m in &moves {
            if !inside(&root, &m.from) || !inside(&root, &m.to) {
                return Err(format!("{} is not inside the project", m.to));
            }
            let (from, to) = (Path::new(&m.from), Path::new(&m.to));
            zips::check_saved(from)?;
            if to.symlink_metadata().is_ok() {
                if !m.replace {
                    return Err(format!("{} already exists", m.to));
                }
                trash_inside(&root, &m.to)?;
            }
            if let Some(parent) = to.parent() {
                fs::create_dir_all(parent).map_err(err)?;
            }
            let (Some(folder), Some(name)) = (from.parent(), from.file_name()) else { continue };
            let folder = folder.to_string_lossy();
            let name = name.to_string_lossy();
            let tracked = ["--literal-pathspecs", "ls-files", "--", &name];
            let by_git = crate::git::run::git(&folder, &tracked).is_some_and(|files| !files.is_empty())
                && crate::git::run::change(&folder, &["mv", "--", &m.from, &m.to], None).is_ok();
            if !by_git {
                fs::rename(from, to).map_err(err)?;
            }
        }
        // Deepest first; a folder that still holds something (ignored files, say) stays.
        for dir in merged.iter().rev() {
            if inside(&root, dir) {
                let _ = fs::remove_dir(dir);
            }
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn rename_path(root: String, path: String, name: String) -> Result<String> {
    crate::git::run::blocking(move || rename(&root, &path, &name)).await
}

pub fn rename(root: &str, path: &str, name: &str) -> Result<String> {
    if !inside(root, path) {
        return Err(format!("{path} is not inside the project"));
    }
    if matches!(name, "" | "." | "..") || name.contains(['/', '\\']) {
        return Err(format!("\"{name}\" is not a valid name"));
    }
    if zips::has(Path::new(root)) {
        let to = Path::new(path).with_file_name(name);
        if to != Path::new(path) {
            if kind(&to).is_some() {
                return Err(format!("{name} already exists"));
            }
            zips::relocate(Path::new(root), "Rename", &[(path.into(), to.clone())], &[]).unwrap_or(Ok(()))?;
        }
        return Ok(to.to_string_lossy().into_owned());
    }
    let from = Path::new(path);
    zips::check_saved(from)?;
    let (Some(folder), Some(old)) = (from.parent(), from.file_name()) else {
        return Err(format!("{path} cannot be renamed"));
    };
    let old = old.to_string_lossy();
    let to = folder.join(name);
    // Where case does not matter, `a.ts` to `A.ts` finds itself already there.
    let recased = old.to_lowercase() == name.to_lowercase() && same_file(from, &to);
    if old != name && !recased && to.symlink_metadata().is_ok() {
        return Err(format!("{name} already exists"));
    }
    if old != name {
        let folder = folder.to_string_lossy();
        let tracked = ["--literal-pathspecs", "ls-files", "--", &old];
        if crate::git::run::git(&folder, &tracked).is_some_and(|files| !files.is_empty()) {
            let mv = |a: &str, b: &str| crate::git::run::change(&folder, &["mv", "--", a, b], None);
            if recased {
                // Git cannot move a folder onto itself, so it goes by way of another name.
                let aside = format!("{name}.brisa-{}", std::process::id());
                mv(&old, &aside)?;
                mv(&aside, name)?;
            } else {
                mv(&old, name)?;
            }
        } else {
            fs::rename(from, &to).map_err(err)?;
        }
    }
    Ok(to.to_string_lossy().into_owned())
}

#[cfg(unix)]
fn same_file(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (a.symlink_metadata(), b.symlink_metadata()) {
        (Ok(a), Ok(b)) => (a.dev(), a.ino()) == (b.dev(), b.ino()),
        _ => false,
    }
}

#[cfg(not(unix))]
fn same_file(_: &Path, b: &Path) -> bool {
    b.symlink_metadata().is_ok()
}

const LIST_LIMIT: usize = 20_000;

/// Every file of the project, relative to it, for the file search.
#[tauri::command]
pub async fn list_files(root: String) -> Vec<String> {
    if let Some(mut found) = zips::list(Path::new(&root), u64::MAX) {
        found.truncate(LIST_LIMIT);
        return found;
    }
    if let Some(mut found) = crate::git::list(&root) {
        found.retain(|path| !path.split('/').any(|part| part == ".idea"));
        found.truncate(LIST_LIMIT);
        return found;
    }
    // Outside git: walk the folder, still honoring any `.gitignore`.
    let skip = [
        ".git",
        ".idea",
        ".brisa",
        ".DS_Store",
        "node_modules",
        "target",
        ".venv",
        "__pycache__",
    ];
    ignore::WalkBuilder::new(&root)
        .hidden(false)
        .require_git(false)
        .filter_entry(move |entry| !skip.iter().any(|s| entry.file_name() == *s))
        .build()
        .flatten()
        .filter(|entry| entry.file_type().is_some_and(|t| !t.is_dir()))
        .filter_map(|entry| {
            let path = entry.path().strip_prefix(&root).ok()?;
            Some(path.to_string_lossy().into_owned())
        })
        .take(LIST_LIMIT)
        .collect()
}

/// Layout and open files live in `<project>/.brisa/workspace.json`, which ignores itself.
/// Other local state (`workflow-runs`, `problems`) lives beside it, one JSON file per name.
fn cache_file(root: &str, name: &str) -> Result<std::path::PathBuf> {
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_lowercase() || c == '-') {
        return Err(format!("Not a cache name: {name}"));
    }
    Ok(Path::new(root).join(".brisa").join(format!("{name}.json")))
}

#[tauri::command]
pub async fn load_cache(root: String, name: String) -> Option<String> {
    fs::read_to_string(cache_file(&root, &name).ok()?).ok()
}

#[tauri::command]
pub async fn save_cache(root: String, name: String, json: String) -> Result<()> {
    let file = cache_file(&root, &name)?;
    // A late save must not bring back a temporary project that was moved or deleted.
    if !Path::new(&root).is_dir() {
        return Ok(());
    }
    let dir = file.parent().unwrap();
    fs::create_dir_all(dir).map_err(err)?;
    if !dir.join(".gitignore").exists() {
        fs::write(dir.join(".gitignore"), "*\n").map_err(err)?;
    }
    fs::write(file, json).map_err(err)
}

#[tauri::command]
pub async fn load_workspace(root: String) -> Option<String> {
    load_cache(root, "workspace".into()).await
}

#[tauri::command]
pub async fn save_workspace(root: String, json: String) -> Result<()> {
    save_cache(root, "workspace".into(), json).await
}

/// The project history entries whose folder is gone.
#[tauri::command]
pub async fn missing_folders(paths: Vec<String>) -> Vec<String> {
    paths
        .into_iter()
        .filter(|p| !Path::new(p).is_dir())
        .collect()
}

/// The folder given on the command line, as in `brisa .`. `--temp` comes back as is: the window asks which template.
#[tauri::command(async)]
pub fn initial_project() -> Option<String> {
    let path = std::env::args().nth(1).filter(|arg| arg.as_str() != crate::NEW_WINDOW)?;
    if path == "--temp" {
        return Some(path);
    }
    let path = fs::canonicalize(path).ok().filter(|p| p.is_dir())?;
    Some(path.to_string_lossy().into_owned())
}

/// Changes nobody looks at: the app's own folder, installed packages and build output, and the inside of
/// `.git` apart from what a commit, a checkout or staging touches. They come in thousands during an install
/// or a build, and each one would make every card ask again.
fn noise(path: &Path) -> bool {
    let names: Vec<&std::ffi::OsStr> = path.components().map(|c| c.as_os_str()).collect();
    if names.iter().any(|n| *n == ".brisa" || *n == "node_modules" || *n == "target") {
        return true;
    }
    // On its way to being a saved file, which tells about itself.
    if names.last().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(".brisa-") && n.ends_with(".tmp")) {
        return true;
    }
    let Some(at) = names.iter().position(|n| *n == ".git") else {
        return false;
    };
    let inside = &names[at + 1..];
    let first = inside.first().and_then(|n| n.to_str()).unwrap_or("");
    let last = inside.last().and_then(|n| n.to_str()).unwrap_or("");
    !(matches!(first, "HEAD" | "config" | "config.worktree" | "index" | "packed-refs" | "refs") && !last.ends_with(".lock"))
}

/// Folders that hold only noise. `.git` itself is one that does not.
fn unseen(folder: &Path) -> bool {
    noise(folder) && folder.file_name().is_none_or(|name| name != ".git")
}

#[derive(Default)]
pub struct Watcher(Mutex<HashMap<String, crate::watch::Watching>>);

/// Emits `fs-changed` with the project root for any change in it. The UI debounces.
#[tauri::command(async)]
pub fn watch(root: String, app: AppHandle, state: State<Watcher>) -> Result<()> {
    let changed = root.clone();
    // A burst (a checkout, an install) is one message: the first event starts a short wait, and the
    // ones that come during it are folded in. Thousands of messages would each wake the window.
    let pending = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    // Whether the burst touched anything outside `.git`: a fetch or a status refresh is only git's own.
    let worktree = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    // Before the first event, which already empties it.
    crate::listing::watched(&root);
    let watching = crate::watch::start(Path::new(&root), unseen, move |event| {
        // Too many at once, and some were lost: anything may have changed.
        let lost = event.need_rescan();
        if !lost && (event.kind.is_access() || event.paths.iter().all(|p| noise(p))) {
            return;
        }
        crate::listing::changed(&changed);
        let outside = lost || event.paths.iter().any(|p| !noise(p) && !p.components().any(|c| c.as_os_str() == ".git"));
        if outside {
            worktree.store(true, std::sync::atomic::Ordering::SeqCst);
        }
        if pending.swap(true, std::sync::atomic::Ordering::SeqCst) {
            return;
        }
        let (app, changed, pending, worktree) = (app.clone(), changed.clone(), pending.clone(), worktree.clone());
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(100));
            pending.store(false, std::sync::atomic::Ordering::SeqCst);
            let files = worktree.swap(false, std::sync::atomic::Ordering::SeqCst);
            let _ = app.emit(if files { "fs-changed" } else { "git-changed" }, &changed);
        });
    });
    let watching = watching.map_err(|e| {
        // Nobody would tell when its files change.
        crate::listing::unwatched(&root);
        err(e)
    })?;
    state.0.lock().unwrap().insert(root, watching);
    Ok(())
}

#[tauri::command(async)]
pub fn unwatch(root: String, state: State<Watcher>) {
    state.0.lock().unwrap().remove(&root);
    crate::listing::unwatched(&root);
}

#[cfg(test)]
mod tests {
    #[test]
    fn skips_noise() {
        let noise = |p: &str| super::noise(std::path::Path::new(p));
        for path in ["/p/.brisa/x", "/p/node_modules/a/b.js", "/p/target/debug/x", "/p/.git/objects/ab/cd", "/p/.git/FETCH_HEAD", "/p/.git/index.lock", "/p/.git/refs/heads/x.lock", "/p/.git/config.lock", "/p/src/.brisa-12-3.tmp"] {
            assert!(noise(path), "{path}");
        }
        for path in ["/p/src/a.ts", "/p/.git/HEAD", "/p/.git/config", "/p/.git/index", "/p/.git/refs/heads/main", "/p/.git/packed-refs", "/p/.gitignore"] {
            assert!(!noise(path), "{path}");
        }
        let unseen = |p: &str| super::unseen(std::path::Path::new(p));
        assert!(!unseen("/p/.git") && !unseen("/p/.git/refs/heads") && !unseen("/p/src"));
        assert!(unseen("/p/.git/objects") && unseen("/p/a/node_modules") && unseen("/p/target"));
    }

    fn folder(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("brisa-files-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn saving_keeps_the_file_what_it_was() {
        use std::fs;
        let dir = folder("save");
        let file = dir.join("a.sh");
        super::write_synced(&file, "new").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "new");
        #[cfg(unix)]
        {
            use std::os::unix::fs::{MetadataExt, PermissionsExt, symlink};
            fs::set_permissions(&file, fs::Permissions::from_mode(0o754)).unwrap();
            symlink("a.sh", dir.join("link")).unwrap();
            super::write_synced(&dir.join("link"), "by link").unwrap();
            assert!(dir.join("link").is_symlink());
            assert_eq!(fs::read_to_string(&file).unwrap(), "by link");
            assert_eq!(fs::metadata(&file).unwrap().mode() & 0o777, 0o754);
            fs::hard_link(&file, dir.join("twin")).unwrap();
            super::write_synced(&file, "both").unwrap();
            assert_eq!(fs::read_to_string(dir.join("twin")).unwrap(), "both");
            symlink("later", dir.join("nowhere")).unwrap();
            super::write_synced(&dir.join("nowhere"), "made").unwrap();
            assert_eq!(fs::read_to_string(dir.join("later")).unwrap(), "made");
        }
        assert!(!fs::read_dir(&dir).unwrap().flatten().any(|e| e.file_name().to_string_lossy().ends_with(".tmp")));
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_text_is_only_new_when_there_is_none() {
        let dir = folder("change");
        let file = dir.join("a");
        assert_eq!(super::read_to_change(&file), Ok(None));
        std::fs::write(&file, b"caf\xe9").unwrap();
        assert!(super::read_to_change(&file).unwrap_err().contains("UTF-8"));
        assert!(super::read_to_change(&dir).is_err());
        let add = |text: &str| super::with_lines(text, |all| all.push("c".into()));
        assert_eq!((add(""), add("a"), add("a\r\nb\r\n")), ("c\n".into(), "a\nc\n".into(), "a\r\nb\r\nc\r\n".into()));
    }

    #[test]
    fn a_copied_folder_keeps_its_links() {
        use std::{fs, os::unix::fs::symlink};
        let dir = folder("links");
        // Two packages that need each other, as pnpm lays them out.
        for (a, b) in [("a", "b"), ("b", "a")] {
            fs::create_dir_all(dir.join(format!("p/{a}/node_modules"))).unwrap();
            symlink(format!("../../{b}"), dir.join(format!("p/{a}/node_modules/{b}"))).unwrap();
        }
        fs::write(dir.join("p/a/i.js"), "x").unwrap();
        super::copy_all(&dir.join("p"), &dir.join("copy")).unwrap();
        assert_eq!(fs::read_link(dir.join("copy/a/node_modules/b")).unwrap().to_str(), Some("../../b"));
        assert_eq!(fs::read_to_string(dir.join("copy/b/node_modules/a/i.js")).unwrap(), "x");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn reads_any_address_on_the_clipboard() {
        for (uri, path) in [
            ("file:///x/50%25%20-%C3%B1.txt\r\n", "/x/50% -ñ.txt"),
            ("file:///x/50%-ñ.txt", "/x/50%-ñ.txt"),
            ("file:///x/%ñ%", "/x/%ñ%"),
            ("file:///x/%+1", "/x/%+1"),
            ("/plain %20", "/plain %20"),
        ] {
            assert_eq!(super::from_uri(uri), path);
        }
    }

    #[test]
    fn only_deletes_inside_the_project() {
        assert!(super::inside("/a/p", "/a/p/src/x.ts"));
        for path in ["/a/p", "/a/p/", "/a", "/a/px/y", "/a/p/../other"] {
            assert!(!super::inside("/a/p", path), "{path}");
        }
    }
}

/// What copying `paths` (from anywhere) into `folder` would do, without doing it.
/// A file copied into its own folder becomes `name copy.ext`.
#[tauri::command]
pub async fn plan_copy(root: String, paths: Vec<String>, folder: String) -> Result<MovePlan> {
    crate::git::run::blocking(move || {
        let target = Path::new(&folder);
        if target != Path::new(&root) && !inside(&root, &folder) {
            return Err(format!("{folder} is not inside the project"));
        }
        let mut plan = MovePlan { moves: vec![], merged: vec![], files: 0 };
        for path in &paths {
            let from = Path::new(path);
            let Some(name) = from.file_name() else { continue };
            if kind(from).is_none() {
                return Err(format!("{path:?} no longer exists"));
            }
            if target.starts_with(from) && from.parent() != Some(target) {
                return Err(format!("{} cannot be copied into itself", name.to_string_lossy()));
            }
            plan.files += count_files(from);
            if from.parent() == Some(target) {
                let to = free_copy(from, target).ok_or_else(|| format!("{path} cannot be copied"))?;
                plan.moves.push(Move {
                    from: path.clone(),
                    to: to.to_string_lossy().into_owned(),
                    exists: false,
                    replace: false,
                });
            } else {
                plan_into(from, &target.join(name), &mut plan);
            }
        }
        Ok(plan)
    })
    .await
}

/// Copies each `from` to its `to`, inside the project. A taken destination marked `replace` goes to the Trash first.
#[tauri::command]
pub async fn copy_paths(root: String, copies: Vec<Move>) -> Result<()> {
    crate::git::run::blocking(move || {
        if zips::has(Path::new(&root)) {
            return in_zip(&root, &copies, |pairs| zips::copy_in(Path::new(&root), "Add", pairs));
        }
        for m in &copies {
            if !inside(&root, &m.to) {
                return Err(format!("{} is not inside the project", m.to));
            }
            let (from, to) = (Path::new(&m.from), Path::new(&m.to));
            if from == to || to.starts_with(from) {
                return Err(format!("{} cannot be copied onto itself", m.to));
            }
            if to.symlink_metadata().is_ok() {
                if !m.replace {
                    return Err(format!("{} already exists", m.to));
                }
                trash_inside(&root, &m.to)?;
            }
            if let Some(parent) = to.parent() {
                fs::create_dir_all(parent).map_err(err)?;
            }
            copy_to_disk(from, to)?;
        }
        Ok(())
    })
    .await
}

/// Sends files that were cut outside the project to the Trash, once they are copied in.
#[tauri::command]
pub async fn trash_outside(paths: Vec<String>) -> Result<()> {
    crate::git::run::blocking(move || {
        for path in paths {
            if let Some(done) = zips::remove(Path::new(&path)) {
                done?;
            } else if Path::new(&path).symlink_metadata().is_ok() {
                to_trash(Path::new(&path))?;
            }
        }
        Ok(())
    })
    .await
}

/// Files on the system clipboard, and whether the other app cut them.
#[derive(serde::Serialize)]
pub struct ClipFiles {
    paths: Vec<String>,
    cut: bool,
}

// The X11 clipboard is served by the context that set it, so one lives as long as the app.
static CLIPBOARD: std::sync::OnceLock<Mutex<clipboard_rs::ClipboardContext>> = std::sync::OnceLock::new();

fn clipboard() -> Result<&'static Mutex<clipboard_rs::ClipboardContext>> {
    if let Some(ctx) = CLIPBOARD.get() {
        return Ok(ctx);
    }
    let ctx = clipboard_rs::ClipboardContext::new().map_err(|e| e.to_string())?;
    Ok(CLIPBOARD.get_or_init(|| Mutex::new(ctx)))
}

/// `/a b` becomes `file:///a%20b`, as file managers write them on the clipboard.
#[cfg(not(any(target_os = "macos", windows)))]
fn to_uri(path: &str) -> String {
    let mut out = String::from("file://");
    for b in path.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'/' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// `file:///a%20b` becomes `/a b`; plain paths stay as they are.
fn from_uri(uri: &str) -> String {
    // The X11 clipboard can end a value with a NUL or a line break.
    let uri = uri.trim_matches(|c: char| c.is_whitespace() || c == '\0');
    let Some(rest) = uri.strip_prefix("file://") else { return uri.to_string() };
    let rest = rest.strip_prefix("localhost").unwrap_or(rest);
    let bytes = rest.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        // By bytes: a bare `%` can stand right before a letter of several.
        let digit = |at: usize| bytes.get(at).and_then(|b| (*b as char).to_digit(16));
        if bytes[i] == b'%' && let (Some(high), Some(low)) = (digit(i + 1), digit(i + 2)) {
            out.push((high * 16 + low) as u8);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Puts files on the system clipboard, to paste in the file manager or other apps.
#[tauri::command]
pub async fn clipboard_set_files(paths: Vec<String>, cut: bool) -> Result<()> {
    use clipboard_rs::Clipboard;
    let ctx = clipboard()?.lock().map_err(err)?;
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        use clipboard_rs::ClipboardContent::{Files, Other};
        let uris: Vec<String> = paths.iter().map(|p| to_uri(p)).collect();
        // What Nautilus and Dolphin read to tell a cut from a copy. On X11 the first of a format wins, so these go first.
        let mut contents = vec![Other(
            "x-special/gnome-copied-files".into(),
            format!("{}\n{}", if cut { "cut" } else { "copy" }, uris.join("\n")).into_bytes(),
        )];
        if cut {
            contents.push(Other("application/x-kde-cutselection".into(), b"1".to_vec()));
        }
        contents.push(Files(uris));
        ctx.set(contents).map_err(|e| e.to_string())
    }
    #[cfg(any(target_os = "macos", windows))]
    {
        let _ = cut;
        ctx.set_files(paths).map_err(|e| e.to_string())
    }
}

/// The files on the system clipboard, empty when it holds something else.
#[tauri::command]
pub async fn clipboard_files() -> Result<ClipFiles> {
    use clipboard_rs::{Clipboard, ContentFormat};
    // A fresh context each time: the long-lived one can answer from what it set itself, not from what was copied since in other apps.
    let ctx = clipboard_rs::ClipboardContext::new().map_err(|e| e.to_string())?;
    if !ctx.has(ContentFormat::Files) {
        return Ok(ClipFiles { paths: vec![], cut: false });
    }
    let paths: Vec<String> = ctx
        .get_files()
        .map_err(|e| e.to_string())?
        .iter()
        .map(|p| from_uri(p))
        .filter(|p| !p.is_empty())
        .collect();
    // Other apps mark a cut: Nautilus and Dolphin on Linux, Explorer's drop effect on Windows. Finder has none.
    #[cfg(target_os = "linux")]
    let cut = ctx.get_buffer("x-special/gnome-copied-files").is_ok_and(|b| b.starts_with(b"cut"))
        || ctx.get_buffer("application/x-kde-cutselection").is_ok_and(|b| b.first() == Some(&b'1'));
    #[cfg(windows)]
    let cut = ctx.get_buffer("Preferred DropEffect").is_ok_and(|b| b.first() == Some(&2));
    #[cfg(not(any(target_os = "linux", windows)))]
    let cut = false;
    Ok(ClipFiles { paths, cut })
}
