//! What is installed, what is newest, and updating with the script of the `brisa` command
//! (app/brisa.sh), which the app carries with it.

use crate::git::run::{blocking, change, git, read};
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, SystemTime},
};
use tauri::{AppHandle, Emitter, Manager, State, path::BaseDirectory};

/// Sent when an update asked for in this window has installed.
const INSTALLED: &str = "update-installed";

pub struct Updater {
    /// When the running app was installed.
    started: Option<SystemTime>,
    /// An update started from this window is still running.
    running: Arc<AtomicBool>,
    /// Open Brisa again on exit, on this folder if there is one.
    relaunch: Mutex<Option<Option<String>>>,
}

/// Where updates install on Linux, however the running app was installed.
fn appimage() -> Option<PathBuf> {
    Some(home()?.join(".local/share/brisa/Brisa.AppImage"))
}

/// When the file an update replaces was written. Inside an AppImage the running program is part of
/// a mounted image, which never changes.
fn installed() -> Option<SystemTime> {
    let file = if cfg!(target_os = "linux") {
        appimage()?
    } else {
        std::env::current_exe().ok()?
    };
    fs::metadata(file).ok()?.modified().ok()
}

impl Updater {
    pub fn new() -> Self {
        Updater {
            started: installed(),
            running: Default::default(),
            relaunch: Default::default(),
        }
    }
}

fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

/// Where the `brisa` command keeps its files.
fn state_folder() -> Option<PathBuf> {
    if cfg!(windows) {
        let local = std::env::var_os("LOCALAPPDATA")?;
        return Some(PathBuf::from(local).join("BrisaCommand"));
    }
    Some(home()?.join(".cache/brisa"))
}

/// Brisa's source, compiled here, and the files of the last release: what updates are installed from.
pub fn builds() -> Vec<PathBuf> {
    let state = state_folder().unwrap_or_default();
    vec![state.join("source"), state.join("release")]
}

/// Whether `brisa.sh` holds its lock. One this old was left by a build that was killed.
pub fn building() -> bool {
    held(&state_folder().unwrap_or_default().join("updating"))
}

fn held(lock: &Path) -> bool {
    fs::metadata(lock)
        .and_then(|m| m.modified())
        .is_ok_and(|at| {
            at.elapsed()
                .is_ok_and(|age| age < Duration::from_secs(3600))
        })
}

/// The lock of `brisa.sh`, so no update starts while its files are deleted. Released when dropped.
pub struct Lock(PathBuf);

impl Drop for Lock {
    fn drop(&mut self) {
        let _ = fs::remove_dir(&self.0);
    }
}

pub fn lock() -> Result<Lock, String> {
    lock_at(state_folder().ok_or("There is no home folder")?.join("updating"))
}

fn lock_at(lock: PathBuf) -> Result<Lock, String> {
    if !held(&lock) {
        let _ = fs::remove_dir(&lock);
    }
    fs::create_dir_all(lock.parent().unwrap_or(&lock)).map_err(|e| e.to_string())?;
    match fs::create_dir(&lock) {
        Ok(()) => Ok(Lock(lock)),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            Err("An update is being built. Try again when it finishes.".into())
        }
        Err(e) => Err(e.to_string()),
    }
}

/// The update script inside the app. Windows has none.
fn script(app: &AppHandle) -> Option<PathBuf> {
    let path = app
        .path()
        .resolve("brisa.sh", BaseDirectory::Resource)
        .ok()?;
    (!cfg!(windows) && path.is_file()).then_some(path)
}

/// The `Brisa.app` this process runs from (macOS), which an update replaces.
fn bundle(exe: &Path) -> Option<&Path> {
    let app = exe.ancestors().nth(3)?;
    (cfg!(target_os = "macos") && app.extension()? == "app").then_some(app)
}

/// The repository updates come from. An app copied out of a `.dmg` learns it from its build.
fn origin(state: &Path) -> Option<String> {
    let file = state.join("origin");
    if let Ok(saved) = fs::read_to_string(&file) {
        return Some(saved.trim().to_owned());
    }
    let built = env!("BRISA_ORIGIN");
    if built.is_empty() {
        return None;
    }
    fs::create_dir_all(state).ok()?;
    fs::write(file, format!("{built}\n")).ok()?;
    Some(built.to_owned())
}

/// True when the app was reinstalled while running: a restart applies it.
#[tauri::command(async)]
pub fn update_ready(updater: State<Updater>) -> bool {
    installed().is_some_and(|current| Some(current) != updater.started)
}

#[derive(serde::Serialize)]
pub struct Status {
    version: String,
    commit: &'static str,
    date: &'static str,
    branch: &'static str,
    /// Seconds since 1970.
    installed: Option<u64>,
    can_update: bool,
    running: bool,
    /// It was asked for in this window, which restarts once it is installed.
    restarts: bool,
    /// The last attempt did not install.
    failed: bool,
    /// Why, when the update script knows.
    reason: String,
    log: String,
}

#[tauri::command]
pub async fn update_status(app: AppHandle, updater: State<'_, Updater>) -> Result<Status, String> {
    let state = state_folder().unwrap_or_default();
    let locked = building();
    let log = fs::read(state.join("update.log")).unwrap_or_default();
    let log = String::from_utf8_lossy(&log[log.len().saturating_sub(4000)..]).into_owned();
    Ok(Status {
        version: app.package_info().version.to_string(),
        commit: env!("BRISA_COMMIT"),
        date: env!("BRISA_DATE"),
        branch: env!("BRISA_BRANCH"),
        installed: updater
            .started
            .and_then(|at| at.duration_since(SystemTime::UNIX_EPOCH).ok())
            .map(|d| d.as_secs()),
        can_update: script(&app).is_some(),
        running: locked || updater.running.load(Ordering::Relaxed),
        restarts: updater.running.load(Ordering::Relaxed),
        failed: failed(&log),
        reason: reason(&log),
        log,
    })
}

fn failed(log: &str) -> bool {
    log.trim_end().ends_with("update failed")
}

fn reason(log: &str) -> String {
    let line = log.lines().rev().find_map(|l| l.strip_prefix("brisa: "));
    line.filter(|_| failed(log)).unwrap_or_default().to_owned()
}

#[derive(serde::Serialize, Debug)]
pub struct Change {
    commit: String,
    date: String,
    subject: String,
    /// Not in the installed build.
    new: bool,
}

#[derive(serde::Serialize, Debug, Default)]
pub struct Latest {
    /// `master` or a release tag. Empty when there is no release yet.
    name: String,
    commit: String,
    available: bool,
    /// The installed commit is not part of the published history (a local build).
    unknown: bool,
    changes: Vec<Change>,
}

/// Reads the newest version of `channel` from the history-only copy of the repository in `repo`.
fn latest(repo: &str, channel: &str, installed: &str) -> Result<Latest, String> {
    let (name, full) = if channel == "stable" {
        let args = [
            "for-each-ref",
            "--sort=-v:refname",
            "--count=1",
            "--format=%(refname)",
            "refs/tags/v*",
        ];
        let tag = read(repo, &args)?.trim().to_owned();
        if tag.is_empty() {
            return Ok(Latest::default());
        }
        (tag.trim_start_matches("refs/tags/").to_owned(), tag)
    } else {
        ("master".to_owned(), "refs/heads/master".to_owned())
    };
    let spec = format!("{full}^{{commit}}");
    let commit = read(repo, &["rev-parse", &spec])?.trim().to_owned();

    // The commits the installed build lacks. `None` when git does not know that build.
    let range = format!("{installed}..{commit}");
    let missing = (!installed.is_empty())
        .then(|| git(repo, &["rev-list", &range, "--"]))
        .flatten();
    let log = read(
        repo,
        &["log", "-n", "10", "--format=%H%x1f%cI%x1f%s", &commit, "--"],
    )?;
    let changes = log
        .lines()
        .filter_map(|line| {
            let mut fields = line.splitn(3, '\u{1f}');
            let (commit, date, subject) = (fields.next()?, fields.next()?, fields.next()?);
            Some(Change {
                new: missing.as_ref().is_some_and(|m| m.contains(commit)),
                commit: commit.into(),
                date: date.into(),
                subject: subject.into(),
            })
        })
        .collect();
    Ok(Latest {
        available: missing
            .as_ref()
            .map_or(commit != installed, |m| !m.trim().is_empty()),
        unknown: missing.is_none(),
        name,
        commit,
        changes,
    })
}

/// Fetches `refs` of the repository the app was installed from into a copy of its history, without its files.
fn history(state: &Path, refs: &str) -> Result<String, String> {
    let origin = origin(state).ok_or("This build does not know where updates come from.")?;
    let unreadable = |e: String| {
        format!("Cannot read {origin}. For a private repository, run: gh auth login\n{e}")
    };
    let repo = state.join("changelog.git");
    let (state, repo) = (state.to_string_lossy(), repo.to_string_lossy());
    if git(&repo, &["rev-parse", "--git-dir"]).is_none() {
        let args = ["clone", "-q", "--bare", "--filter=tree:0", "--", &origin];
        change(&state, &[&args[..], &[&*repo]].concat(), None).map_err(unreadable)?;
    }
    let fetch = ["fetch", "-q", "--prune", "origin", refs, "+refs/tags/*:refs/tags/*"];
    change(&repo, &fetch, None).map_err(unreadable)?;
    Ok(repo.into_owned())
}

fn check(state: &Path, channel: &str) -> Result<Latest, String> {
    let repo = history(state, "+refs/heads/master:refs/heads/master")?;
    latest(&repo, channel, env!("BRISA_COMMIT"))
}

/// What a commit is, to show before it is installed.
#[derive(serde::Serialize, Debug)]
pub struct Offer {
    commit: String,
    subject: String,
    author: String,
    /// The branch or release it is on.
    place: String,
}

/// Only what is on a branch or a release of the repository: anyone can offer commits from a fork.
fn offer(repo: &str, commit: &str) -> Result<Offer, String> {
    let nowhere = || format!("Commit {commit} is on no branch or release of Brisa's repository, so it is not installed.");
    let full = git(repo, &["rev-parse", "--verify", "-q", &format!("{commit}^{{commit}}")]).ok_or_else(nowhere)?;
    let full = full.trim();
    let places = read(repo, &["for-each-ref", "--contains", full, "--format=%(refname)", "refs/heads", "refs/tags"])?;
    let place = places.lines().find(|place| *place == "refs/heads/master").or(places.lines().next()).ok_or_else(nowhere)?;
    let about = read(repo, &["log", "-1", "--format=%an%x1f%s", full, "--"])?;
    let (author, subject) = about.trim_end().split_once('\u{1f}').unwrap_or_default();
    Ok(Offer {
        commit: full.into(),
        subject: subject.into(),
        author: author.into(),
        place: place.trim_start_matches("refs/heads/").trim_start_matches("refs/tags/").into(),
    })
}

#[tauri::command]
pub async fn update_offer(commit: String) -> Result<Offer, String> {
    if !is_hash(&commit) {
        return Err(NOT_A_HASH.into());
    }
    let state = state_folder().ok_or("No home folder")?;
    blocking(move || offer(&history(&state, "+refs/heads/*:refs/heads/*")?, &commit)).await
}

const NOT_A_HASH: &str = "A commit hash has 7 to 40 letters a-f and digits.";

fn is_hash(text: &str) -> bool {
    (7..=40).contains(&text.len()) && text.chars().all(|c| c.is_ascii_hexdigit())
}

#[tauri::command]
pub async fn update_check(channel: String) -> Result<Latest, String> {
    let state = state_folder().ok_or("No home folder")?;
    blocking(move || check(&state, &channel)).await
}

/// The update script, set to replace this app.
fn updating(app: &AppHandle) -> Option<Command> {
    let (script, home) = script(app).zip(home())?;
    origin(&state_folder()?)?;
    // Apps started from Finder have a short PATH, and a canary build needs these.
    let path = crate::spawn::var("PATH").unwrap_or_default();
    let extra = [".deno/bin", ".cargo/bin", ".local/bin"].map(|dir| home.join(dir));
    let paths = std::env::split_paths(&path)
        .chain(extra)
        .chain(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    let mut command = crate::spawn::command("nice");
    command
        .args(["-n", "10", "sh"])
        .arg(script)
        .env("PATH", std::env::join_paths(paths).unwrap_or(path.clone()))
        .env("BRISA_COMMIT", env!("BRISA_COMMIT"))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Some(target) = std::env::current_exe().ok().as_deref().and_then(bundle) {
        command.env("BRISA_APP", target);
    }
    Some(command)
}

/// An app opened without the `brisa` command (Finder, Dock) updates itself too. The script reads
/// `update.auto` and `update.channel`.
pub fn auto(app: &AppHandle) {
    let installed = std::env::current_exe().is_ok_and(|exe| bundle(&exe).is_some());
    if cfg!(debug_assertions) || !installed {
        return;
    }
    if let Some(Ok(mut child)) = updating(app).map(|mut c| c.arg("--update-now").spawn()) {
        std::thread::spawn(move || child.wait());
    }
}

/// Updates now, even with automatic updates off.
#[tauri::command(async)]
pub fn update_start(
    app: AppHandle,
    updater: State<Updater>,
    channel: String,
    commit: Option<String>,
) -> Result<(), String> {
    // Only a hash, so nothing else reaches the script.
    let commit = commit
        .map(|c| c.trim().to_owned())
        .filter(|c| !c.is_empty());
    if commit.as_ref().is_some_and(|c| !is_hash(c)) {
        return Err(NOT_A_HASH.into());
    }
    let mut command = updating(&app).ok_or("This build cannot update itself")?;
    if updater.running.swap(true, Ordering::Relaxed) {
        return Ok(());
    }
    let before = installed();
    let child = command
        .arg("--force-update")
        .env("BRISA_CHANNEL", channel)
        .envs(commit.map(|c| ("BRISA_TARGET", c)))
        .spawn();
    let running = updater.running.clone();
    match child {
        Ok(mut child) => {
            std::thread::spawn(move || {
                let _ = child.wait();
                running.store(false, Ordering::Relaxed);
                // The script also succeeds when it installs nothing: look at the app itself.
                let log = state_folder().and_then(|s| fs::read(s.join("update.log")).ok());
                let failed = log.is_some_and(|log| failed(&String::from_utf8_lossy(&log)));
                let current = installed();
                if current.is_some() && current != before && !failed {
                    let _ = app.emit(INSTALLED, ());
                }
            });
            Ok(())
        }
        Err(e) => {
            running.store(false, Ordering::Relaxed);
            Err(e.to_string())
        }
    }
}

/// Quits as usual, then opens the installed Brisa, on `folder` if given.
#[tauri::command]
pub fn update_restart(app: AppHandle, updater: State<Updater>, folder: Option<String>) {
    *updater.relaunch.lock().unwrap() = Some(folder);
    // Gone from the screen at once, so the new window never shares it with the closing one.
    for window in app.webview_windows().values() {
        let _ = window.hide();
    }
    app.exit(0);
}

/// What opens the installed Brisa: the app bundle on macOS, the AppImage on Linux, else the
/// program that is running.
fn reopening(exe: &Path, appimage: Option<&Path>, folder: Option<&str>, new_window: bool, more: &[&str]) -> Command {
    let extra: Vec<&str> = folder.into_iter().chain(new_window.then_some(crate::NEW_WINDOW)).chain(more.iter().copied()).collect();
    if let Some(app) = bundle(exe) {
        let mut command = crate::spawn::command("open");
        command.arg("-n").arg(app);
        if !extra.is_empty() {
            command.arg("--args").args(&extra);
        }
        return command;
    }
    let appimage = appimage.filter(|file| cfg!(target_os = "linux") && file.is_file());
    // `spawn::command` leaves out what the running AppImage added to the environment.
    let mut command = crate::spawn::command(appimage.unwrap_or(exe));
    command.args(extra);
    command
}

/// Starts a new Brisa process (so a new window), on `folder` if given.
pub fn open_new(app: &AppHandle, folder: Option<&str>, new_window: bool) {
    open_with(app, folder, new_window, &[]);
}

/// Like `open_new`, with more arguments after the folder.
pub fn open_with(app: &AppHandle, folder: Option<&str>, new_window: bool, more: &[&str]) {
    let Ok(exe) = tauri::process::current_binary(&app.env()) else {
        return;
    };
    let mut command = reopening(&exe, appimage().as_deref(), folder, new_window, more);
    // The current folder may be inside the AppImage, which goes away with this process.
    if let Some(home) = home() {
        command.current_dir(home);
    }
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    // Not stopped by a Ctrl+C in the terminal this one was started from.
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    if let Err(e) = command.spawn() {
        eprintln!("Could not open Brisa again: {e}");
    }
}

const RELAUNCH_PAUSE: std::time::Duration = std::time::Duration::from_millis(300);

/// Called last on exit, once terminals and temporary projects are gone.
pub fn relaunch(app: &AppHandle) {
    let Some(folder) = app.state::<Updater>().relaunch.lock().unwrap().take() else {
        return;
    };
    // Lets the display server drop the old window before the new one maps at the same spot
    // (on Linux a transparent window opened over a closing one came up broken).
    std::thread::sleep(RELAUNCH_PAUSE);
    open_new(app, folder.as_deref(), false);
}

/// Opens `folder` in a new window, like `brisa <folder>`; this window stays as it is.
#[tauri::command(async)]
pub fn open_window(app: AppHandle, folder: String) -> Result<(), String> {
    if !Path::new(&folder).is_dir() {
        return Err("That folder does not exist".into());
    }
    open_new(&app, Some(&folder), true);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_holds_the_update_lock_at_a_time() {
        let file = std::env::temp_dir().join(format!("brisa-lock-{}/updating", std::process::id()));
        let first = lock_at(file.clone()).unwrap();
        assert!(held(&file) && lock_at(file.clone()).is_err());
        drop(first);
        assert!(!held(&file));
        drop(lock_at(file.clone()).unwrap());
        fs::remove_dir(file.parent().unwrap()).unwrap();
    }

    #[test]
    fn offers_only_commits_of_the_repository() {
        let dir = std::env::temp_dir().join(format!("brisa-offer-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let repo = dir.to_string_lossy();
        let run = |args: &[&str]| change(&repo, args, None).unwrap().trim().to_owned();
        run(&["init", "-q", "-b", "master"]);
        run(&["config", "user.name", "Ana"]);
        run(&["config", "user.email", "ana@example.com"]);
        let commit = |subject: &str| {
            run(&["commit", "-q", "--allow-empty", "-m", subject]);
            run(&["rev-parse", "HEAD"])
        };
        let first = commit("First");
        run(&["checkout", "-q", "-b", "fix/one"]);
        let fix = commit("Fix it");
        run(&["checkout", "-q", "--detach"]);
        // As GitHub keeps the pull request of a fork.
        let fork = commit("From a fork");
        run(&["update-ref", "refs/pull/1/head", "HEAD"]);

        let found = offer(&repo, &fix[..8]).unwrap();
        assert_eq!((found.commit, &*found.subject, &*found.author, &*found.place), (fix, "Fix it", "Ana", "fix/one"));
        assert_eq!(offer(&repo, &first).unwrap().place, "master");
        assert!(offer(&repo, &fork).unwrap_err().contains("no branch or release"));
        assert!(offer(&repo, "0123456789").is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn says_why_the_last_update_failed() {
        let log = "building\nbrisa: Needs Rust.\nTue: update failed\n";
        assert_eq!(reason(log), "Needs Rust.");
        assert_eq!(reason("brisa: old\nTue: updated\n"), "");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn finds_the_app_to_replace() {
        let exe = Path::new("/Applications/Brisa.app/Contents/MacOS/brisa");
        assert_eq!(bundle(exe), Some(Path::new("/Applications/Brisa.app")));
        assert_eq!(bundle(Path::new("/code/target/debug/brisa")), None);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn passes_the_preview_flag_after_the_folder() {
        let installed = std::env::current_exe().unwrap();
        let command = reopening(Path::new("/usr/bin/brisa"), Some(&installed), Some("/code"), true, &["--preview=http://localhost:3000"]);
        let args: Vec<_> = command.get_args().collect();
        assert_eq!(args, ["/code", "--new-window", "--preview=http://localhost:3000"]);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn reopens_the_app_bundle() {
        let exe = Path::new("/Applications/Brisa.app/Contents/MacOS/brisa");
        let command = reopening(exe, None, Some("/code/a b"), false, &[]);
        assert_eq!(command.get_program(), "open");
        let args: Vec<_> = command.get_args().collect();
        assert_eq!(
            args,
            ["-n", "/Applications/Brisa.app", "--args", "/code/a b"]
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn reopens_the_installed_appimage() {
        let installed = std::env::current_exe().unwrap();
        let command = reopening(Path::new("/usr/bin/brisa"), Some(&installed), None, false, &[]);
        assert_eq!(command.get_program(), installed);
        let missing = Path::new("/nowhere/Brisa.AppImage");
        let command = reopening(Path::new("/usr/bin/brisa"), Some(missing), Some("/code"), false, &[]);
        assert_eq!(command.get_program(), "/usr/bin/brisa");
        assert_eq!(command.get_args().collect::<Vec<_>>(), ["/code"]);
        let command = reopening(Path::new("/usr/bin/brisa"), Some(missing), Some("/code"), true, &[]);
        assert_eq!(command.get_args().collect::<Vec<_>>(), ["/code", crate::NEW_WINDOW]);
    }

    #[test]
    fn tells_what_the_installed_build_lacks() {
        let dir = std::env::temp_dir().join(format!("brisa-update-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let root = dir.to_str().unwrap();
        let run = |args: &[&str]| change(root, args, None).unwrap();
        run(&["init", "-q"]);
        run(&["symbolic-ref", "HEAD", "refs/heads/master"]);
        let commit = |message: &str| {
            let user = ["-c", "user.name=t", "-c", "user.email=t@t"];
            let args = [
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-q",
                "--allow-empty",
                "-m",
            ];
            run(&[&user[..], &args[..], &[message]].concat());
            run(&["rev-parse", "HEAD"]).trim().to_owned()
        };
        assert_eq!(latest(root, "stable", "").unwrap().name, "");
        let first = commit("first");
        run(&["tag", "v0.1.0"]);
        let second = commit("second");

        let behind = latest(root, "canary", &first).unwrap();
        assert!(behind.available && !behind.unknown);
        assert_eq!(
            behind.changes.iter().map(|c| c.new).collect::<Vec<_>>(),
            [true, false]
        );

        // Newer than the release is up to date, not an update.
        let ahead = latest(root, "stable", &second).unwrap();
        assert_eq!((ahead.name.as_str(), ahead.available), ("v0.1.0", false));

        let local = latest(root, "canary", "0000000000000000000000000000000000000000").unwrap();
        assert!(local.available && local.unknown);
        fs::remove_dir_all(&dir).unwrap();
    }
}
