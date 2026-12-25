//! Asks before git runs programs that a project's own settings name. The user's settings and the
//! system's are never questioned, and a project that names no program is never asked about.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap},
    fs,
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex, MutexGuard},
    time::SystemTime,
};

/// What every git command answers while the project is not trusted.
const HELD: &str = "Git is off until you trust this project: its own Git settings name programs to run.";

/// Submodules inside submodules, at most.
const DEPTH: usize = 8;

/// What `git lfs install --local` writes: the program is the user's own Git LFS.
const LFS: [(&str, &str); 5] = [
    ("filter.lfs.clean", "git-lfs clean -- %f"),
    ("filter.lfs.smudge", "git-lfs smudge -- %f"),
    ("filter.lfs.smudge", "git-lfs smudge --skip -- %f"),
    ("filter.lfs.process", "git-lfs filter-process"),
    ("filter.lfs.process", "git-lfs filter-process --skip"),
];

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Setting {
    /// Path of the submodule that has it, or empty for the project itself.
    module: String,
    name: String,
    value: String,
}

#[derive(Clone, Serialize)]
pub struct Question {
    /// Stands for exactly these settings of this repository: any change makes another one.
    id: String,
    settings: Vec<Setting>,
}

/// A settings file and when it last changed; `None` while it does not exist.
type Stamp = (PathBuf, Option<(SystemTime, u64)>);

#[derive(Default)]
struct Checked {
    done: bool,
    /// Unset when nothing has to be asked.
    question: Option<Question>,
    stamps: Vec<Stamp>,
    /// Other files are included, which can change on their own: look every time.
    again: bool,
}

static CHECKED: LazyLock<Mutex<HashMap<String, Arc<Mutex<Checked>>>>> = LazyLock::new(Mutex::default);
/// One at a time reads and writes the file with the answers.
static ANSWERS: Mutex<()> = Mutex::new(());

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Fails when git has to stay off in the project. Goes before every git command.
pub fn check(root: &str) -> Result<(), String> {
    match question(root)? {
        Some(_) => Err(HELD.into()),
        None => Ok(()),
    }
}

/// What to ask about the project, or `None` when it is trusted or names no program.
fn question(root: &str) -> Result<Option<Question>, String> {
    let entry = lock(&CHECKED).entry(root.to_owned()).or_default().clone();
    // Commands that start together wait here for one look instead of each taking their own.
    let mut checked = lock(&entry);
    if !checked.done || checked.again || checked.stamps.iter().any(|(path, was)| stamp(path) != *was) {
        checked.done = false;
        *checked = look(root)?;
    }
    if checked.question.as_ref().is_some_and(|it| trusted(&it.id)) {
        checked.question = None;
    }
    Ok(checked.question.clone())
}

fn stamp(path: &Path) -> Option<(SystemTime, u64)> {
    let meta = fs::metadata(path).ok()?;
    Some((meta.modified().ok()?, meta.len()))
}

fn look(root: &str) -> Result<Checked, String> {
    let mut checked = Checked { done: true, ..Default::default() };
    let mut settings = Vec::new();
    visit(root, "", 0, &mut checked, &mut settings)?;
    if !settings.is_empty() {
        let shared = folders(root).map_or_else(|| root.into(), |[_, shared]| shared);
        let real = fs::canonicalize(&shared).unwrap_or(shared).to_string_lossy().into_owned();
        let mut hash = Sha256::new();
        let parts = settings.iter().flat_map(|it| [&it.module, &it.name, &it.value]);
        for part in std::iter::once(&real).chain(parts) {
            hash.update((part.len() as u64).to_le_bytes());
            hash.update(part);
        }
        checked.question = Some(Question { id: format!("{:x}", hash.finalize()), settings });
    }
    Ok(checked)
}

/// Reads the settings of one repository and of the submodules git would enter from it.
fn visit(root: &str, module: &str, depth: usize, checked: &mut Checked, found: &mut Vec<Setting>) -> Result<(), String> {
    // Before reading, so that a change made meanwhile is seen the next time.
    let folders = folders(root);
    match &folders {
        Some([own, shared]) => {
            for path in [shared.join("config"), own.join("config.worktree")] {
                checked.stamps.push((path.clone(), stamp(&path)));
            }
        }
        None => {
            let path = Path::new(root).join(".git");
            checked.stamps.push((path.clone(), stamp(&path)));
        }
    }
    let list = ask(root, &["config", "--list", "-z", "--show-scope", "--includes"])?;
    let mut fields = list.split('\0');
    while let (Some(scope), Some(setting)) = (fields.next(), fields.next()) {
        if scope != "local" && scope != "worktree" {
            continue;
        }
        // A name alone stands for "true".
        let (name, value) = setting.split_once('\n').unwrap_or((setting, "true"));
        checked.again |= name.starts_with("include");
        if names_program(name, value) {
            found.push(Setting { module: module.into(), name: name.into(), value: value.into() });
        }
    }
    if folders.is_none() || depth == DEPTH {
        return Ok(());
    }
    // Fails in a repository without a work tree, which has no submodules either.
    let top = ask(root, &["rev-parse", "--show-toplevel"]).unwrap_or_default();
    let top = top.trim_end_matches(['\n', '\r']);
    if top.is_empty() {
        return Ok(());
    }
    let files = ask(top, &["ls-files", "-s", "-z"])?;
    for path in files.split('\0').filter(|it| it.starts_with("160000 ")).filter_map(|it| it.split_once('\t')).map(|it| it.1) {
        let inner = Path::new(top).join(path);
        if !inner.join(".git").exists() {
            continue;
        }
        let name = if module.is_empty() { path.to_owned() } else { format!("{module}/{path}") };
        visit(&inner.to_string_lossy(), &name, depth + 1, checked, found)?;
    }
    Ok(())
}

/// The repository's own folder and the one its worktrees share. `None` outside a repository.
fn folders(root: &str) -> Option<[PathBuf; 2]> {
    let one = |which| {
        let path = ask(root, &["rev-parse", which]).ok()?;
        Some(Path::new(root).join(path.trim_end_matches(['\n', '\r'])))
    };
    Some([one("--git-dir")?, one("--git-common-dir")?])
}

/// Whether no repository holds this folder. One that git refuses to read does not count.
pub fn outside(root: &str) -> bool {
    folders(root).is_none() && !Path::new(root).ancestors().any(|folder| folder.join(".git").exists())
}

/// These only read git's own files and run nothing, so they do not wait for an answer.
fn ask(root: &str, args: &[&str]) -> Result<String, String> {
    let output = super::run::unchecked(root).args(args).output().map_err(|e| e.to_string())?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
    }
    Err(String::from_utf8_lossy(&output.stderr).trim().to_owned())
}

/// Whether git may run a program because of this setting. `name` is as git lists it: the first and
/// the last part in lowercase, with anything in between.
fn names_program(name: &str, value: &str) -> bool {
    let Some((section, rest)) = name.split_once('.') else { return false };
    let (middle, key) = rest.rsplit_once('.').unwrap_or(("", rest));
    match (section, key) {
        ("core", "sshcommand" | "gitproxy" | "askpass" | "alternaterefscommand") => true,
        ("credential", "helper") => !plain_helper(value),
        ("filter", "clean" | "smudge" | "process") => !value.is_empty() && !LFS.contains(&(name, value)),
        ("merge", "driver") => !middle.is_empty(),
        ("gpg", "program" | "defaultkeycommand") => true,
        ("remote", "uploadpack" | "receivepack" | "vcs") => true,
        ("protocol", "allow") => true,
        ("submodule", "update") => value.trim_start().starts_with('!'),
        ("sequence", "editor") | ("gc", "recentobjectshook") => true,
        ("hook", "command") => true,
        // Git LFS runs these itself.
        ("lfs", "path") => middle.starts_with("customtransfer."),
        ("lfs", "clean" | "smudge") => middle.starts_with("extension."),
        // Brings in other settings once a condition is met, such as a branch being checked out.
        ("includeif", "path") => true,
        _ => false,
    }
}

/// `store`, `cache --timeout=3600` and the like: helpers that come with git or are installed for it.
fn plain_helper(value: &str) -> bool {
    let (name, options) = value.split_once(' ').unwrap_or((value, ""));
    name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        && !name.starts_with('-')
        && options.chars().all(|c| c.is_ascii_alphanumeric() || " =_./~-".contains(c))
}

#[cfg(not(test))]
fn file() -> Result<PathBuf, String> {
    Ok(crate::settings::folder()?.join("trusted.json"))
}

#[cfg(test)]
fn file() -> Result<PathBuf, String> {
    Ok(std::env::temp_dir().join(format!("brisa-trusted-{}.json", std::process::id())))
}

/// What was trusted, with the folder it was trusted in for whoever reads the file.
fn answers() -> BTreeMap<String, String> {
    file()
        .ok()
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn trusted(id: &str) -> bool {
    let _one = lock(&ANSWERS);
    answers().contains_key(id)
}

fn accept(root: &str, id: String) -> Result<(), String> {
    let _one = lock(&ANSWERS);
    let mut all = answers();
    all.insert(id, root.to_owned());
    let path = file()?;
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(&all).map_err(|e| e.to_string())?;
    crate::files::write_synced(&path, &(text + "\n")).map_err(|e| e.to_string())
}

/// What to ask before git is used in the project, or `None` when there is nothing to ask.
#[tauri::command]
pub async fn trust_question(root: String) -> Result<Option<Question>, String> {
    super::run::blocking(move || question(&root)).await
}

/// The user trusts the settings that were shown. Others that came meanwhile are asked about again.
#[tauri::command]
pub async fn trust_accept(root: String, id: String) -> Result<(), String> {
    super::run::blocking(move || accept(&root, id)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::run::{change, git, unchecked};

    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Folder {
            let dir = std::env::temp_dir().join(format!("brisa-trust-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            let folder = Folder(fs::canonicalize(dir).unwrap());
            folder.raw(&["init", "-q"]);
            folder
        }
        fn root(&self) -> &str {
            self.0.to_str().unwrap()
        }
        /// As a terminal would, without asking.
        fn raw(&self, args: &[&str]) {
            assert!(unchecked(self.root()).args(args).status().unwrap().success(), "{args:?}");
        }
        fn asked(&self) -> Vec<String> {
            let found = question(self.root()).unwrap();
            found.map_or_else(Vec::new, |it| it.settings.into_iter().map(|it| format!("{}:{}", it.module, it.name)).collect())
        }
        fn trust(&self) {
            accept(self.root(), question(self.root()).unwrap().unwrap().id).unwrap();
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn git_waits_until_trusted_and_again_after_a_change() {
        let repo = Folder::new("gate");
        assert!(git(repo.root(), &["status"]).is_some());
        repo.raw(&["config", "filter.x.clean", "cat"]);
        assert!(git(repo.root(), &["status"]).is_none());
        assert_eq!(change(repo.root(), &["add", "-A"], None).unwrap_err(), HELD);
        repo.trust();
        assert!(git(repo.root(), &["status"]).is_some());
        repo.raw(&["config", "filter.x.clean", "cat -v"]);
        assert_eq!(repo.asked(), [":filter.x.clean"]);
        // An answer to what was shown before does not cover what is there now.
        let old = question(repo.root()).unwrap().unwrap().id;
        repo.raw(&["config", "core.sshCommand", "ssh -v"]);
        accept(repo.root(), old).unwrap();
        assert_eq!(repo.asked().len(), 2);
        // Other settings are of no interest.
        repo.trust();
        repo.raw(&["config", "user.name", "Someone"]);
        assert!(repo.asked().is_empty());
    }

    #[test]
    fn finds_what_is_included_or_of_a_worktree() {
        let repo = Folder::new("include");
        repo.raw(&["config", "include.path", "../shared"]);
        assert!(repo.asked().is_empty());
        fs::write(repo.0.join("shared"), "[merge \"x\"]\n\tdriver = cat\n").unwrap();
        assert_eq!(repo.asked(), [":merge.x.driver"]);
        fs::remove_file(repo.0.join("shared")).unwrap();
        assert!(repo.asked().is_empty());
        repo.raw(&["config", "extensions.worktreeConfig", "true"]);
        repo.raw(&["config", "--worktree", "core.askPass", "x"]);
        assert_eq!(repo.asked(), [":core.askpass"]);
    }

    #[test]
    fn looks_into_submodules() {
        let repo = Folder::new("modules");
        let inner = repo.0.join("lib/a b");
        fs::create_dir_all(&inner).unwrap();
        let at = inner.to_str().unwrap();
        let run = |args: &[&str]| assert!(unchecked(at).args(args).status().unwrap().success());
        run(&["init", "-q"]);
        run(&["-c", "user.name=a", "-c", "user.email=a@b", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "x"]);
        run(&["config", "filter.x.smudge", "cat"]);
        assert!(repo.asked().is_empty());
        repo.raw(&["-c", "advice.addEmbeddedRepo=false", "add", "-A"]);
        // The next start of Brisa.
        lock(&CHECKED).remove(repo.root());
        assert_eq!(repo.asked(), ["lib/a b:filter.x.smudge"]);
        // A folder of the project is held back as well.
        fs::create_dir_all(repo.0.join("src")).unwrap();
        assert!(check(repo.0.join("src").to_str().unwrap()).is_err());
        repo.trust();
        assert!(check(repo.0.join("src").to_str().unwrap()).is_ok());
    }

    #[test]
    fn a_folder_that_becomes_a_repository_is_looked_at() {
        let dir = Folder::new("later");
        fs::remove_dir_all(dir.0.join(".git")).unwrap();
        assert!(dir.asked().is_empty());
        dir.raw(&["init", "-q"]);
        dir.raw(&["config", "gpg.ssh.program", "x"]);
        assert_eq!(dir.asked(), [":gpg.ssh.program"]);
    }

    #[test]
    fn common_settings_do_not_ask() {
        for (name, value) in [
            ("core.hookspath", ".husky"),
            ("remote.origin.url", "git@github.com:a/b.git"),
            ("filter.lfs.process", "git-lfs filter-process"),
            ("filter.lfs.required", "true"),
            ("credential.helper", ""),
            ("credential.helper", "osxkeychain"),
            ("credential.https://github.com.helper", "cache --timeout=3600"),
            ("submodule.lib.update", "rebase"),
            ("merge.conflictstyle", "zdiff3"),
            ("branch.main.merge", "refs/heads/main"),
        ] {
            assert!(!names_program(name, value), "{name}");
        }
        for (name, value) in [
            ("filter.lfs.process", "other"),
            ("credential.helper", "!x"),
            ("credential.helper", "/tmp/x"),
            ("credential.helper", "store; x"),
            ("credential.helper", "a/../b"),
            ("credential.https://a.b.helper", "store --file=$(x)"),
            ("submodule.lib.update", "!x"),
            ("remote.a.b.uploadpack", "x"),
            ("hook.x.command", "x"),
            ("lfs.customtransfer.x.path", "x"),
            ("includeif.onbranch:x.path", "x"),
        ] {
            assert!(names_program(name, value), "{name}");
        }
    }
}
