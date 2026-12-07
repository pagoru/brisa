//! What is installed, what is newest, and updating through the `brisa` command (app/brisa.sh).

use crate::git::run::{blocking, change, git, read};
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, SystemTime},
};
use tauri::{AppHandle, State};

pub struct Updater {
    /// When the running app was installed.
    started: Option<SystemTime>,
    /// An update started from this window is still running.
    running: Arc<AtomicBool>,
}

fn installed() -> Option<SystemTime> {
    fs::metadata(std::env::current_exe().ok()?)
        .ok()?
        .modified()
        .ok()
}

impl Updater {
    pub fn new() -> Self {
        Updater {
            started: installed(),
            running: Default::default(),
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

/// The `brisa` command, where it can update on request (not on Windows).
fn launcher() -> Option<PathBuf> {
    let path = home()?.join(".local/bin/brisa");
    (!cfg!(windows) && path.is_file()).then_some(path)
}

/// True when the app was reinstalled while running: a restart applies it.
#[tauri::command]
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
    /// The last attempt did not install.
    failed: bool,
    log: String,
}

#[tauri::command]
pub async fn update_status(app: AppHandle, updater: State<'_, Updater>) -> Result<Status, String> {
    let state = state_folder().unwrap_or_default();
    // A lock this old was left by a build that was killed.
    let locked = fs::metadata(state.join("updating"))
        .and_then(|m| m.modified())
        .is_ok_and(|at| {
            at.elapsed()
                .is_ok_and(|age| age < Duration::from_secs(3600))
        });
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
        can_update: launcher().is_some(),
        running: locked || updater.running.load(Ordering::Relaxed),
        failed: log.trim_end().ends_with("update failed"),
        log,
    })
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

/// Fetches the history of the repository the app was installed from, without its files.
fn check(state: &Path, channel: &str) -> Result<Latest, String> {
    let origin = fs::read_to_string(state.join("origin"))
        .map_err(|_| "Brisa was not installed with its install script, so it cannot check.")?;
    let repo = state.join("changelog.git");
    let (state, repo) = (state.to_string_lossy(), repo.to_string_lossy());
    if git(&repo, &["rev-parse", "--git-dir"]).is_none() {
        let args = [
            "clone",
            "-q",
            "--bare",
            "--filter=tree:0",
            "--",
            origin.trim(),
        ];
        change(&state, &[&args[..], &[&*repo]].concat(), None)?;
    }
    change(
        &repo,
        &[
            "fetch",
            "-q",
            "--prune",
            "origin",
            "+refs/heads/master:refs/heads/master",
            "+refs/tags/*:refs/tags/*",
        ],
        None,
    )?;
    latest(&repo, channel, env!("BRISA_COMMIT"))
}

#[tauri::command]
pub async fn update_check(channel: String) -> Result<Latest, String> {
    let state = state_folder().ok_or("No home folder")?;
    blocking(move || check(&state, &channel)).await
}

/// Runs the same update as `brisa` does in the background, even with automatic updates off.
#[tauri::command]
pub fn update_start(updater: State<Updater>) -> Result<(), String> {
    let (launcher, home) = launcher()
        .zip(home())
        .ok_or("The brisa command is not installed")?;
    if updater.running.swap(true, Ordering::Relaxed) {
        return Ok(());
    }
    // Apps started from Finder have a short PATH, and a canary build needs these.
    let path = std::env::var_os("PATH").unwrap_or_default();
    let extra = [".deno/bin", ".cargo/bin", ".local/bin"].map(|dir| home.join(dir));
    let paths = std::env::split_paths(&path)
        .chain(extra)
        .chain(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    let child = Command::new("sh")
        .arg(launcher)
        .arg("--force-update")
        .env("PATH", std::env::join_paths(paths).unwrap_or(path.clone()))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    let running = updater.running.clone();
    match child {
        Ok(mut child) => {
            std::thread::spawn(move || {
                let _ = child.wait();
                running.store(false, Ordering::Relaxed);
            });
            Ok(())
        }
        Err(e) => {
            running.store(false, Ordering::Relaxed);
            Err(e.to_string())
        }
    }
}

#[tauri::command]
pub fn update_restart(app: AppHandle) {
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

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
