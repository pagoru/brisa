//! Git transport for settings sync (docs/sync/). The merge itself is in app/client/sync.
//!
//! Brisa keeps its own bare clone and builds commits without a working tree, so `settings.json`
//! stays where it is. `refs/heads/sync` is what this computer last committed.

use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::Stdio,
    thread,
    time::{Duration, Instant, UNIX_EPOCH},
};

type Result<T> = std::result::Result<T, String>;

const FILE: &str = "settings.json";
/// The other file kept in the same repository: the shared project list.
const PROJECTS: &str = "projects.json";
/// The color schemes, which are a folder here (schemes.rs) and one file in the repository.
const SCHEMES: &str = "schemes.json";
/// The global views the user chose to sync.
const VIEWS: &str = "views-synced.json";
/// The S3 connections of every project, with their keys only when the user chose to sync those, encrypted.
const S3: &str = crate::s3::FILE;
const OURS: &str = "refs/heads/sync";
const TIMEOUT: Duration = Duration::from_secs(60);

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// A change to `settings.json` made by one commit.
#[derive(serde::Serialize, Debug)]
pub struct Change {
    time: i64,
    before: Option<String>,
    after: Option<String>,
}

#[derive(serde::Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Fetched {
    /// `settings.json` on this computer; `None` while it does not exist.
    local: Option<String>,
    /// The last common version. Meaningless on a first connection.
    base: Option<String>,
    /// The repository's `settings.json`, if it has one.
    theirs: Option<String>,
    /// The repository's commit; `None` while it is empty.
    head: Option<String>,
    /// This computer shares no history with the repository yet.
    first: bool,
    our_changes: Vec<Change>,
    their_changes: Vec<Change>,
}

/// Refuses anything git could read as an option or a helper program, and passwords in addresses.
pub fn check_address(address: &str) -> Result<()> {
    let invalid = || Err("Enter an HTTPS or SSH repository address".to_owned());
    if address.starts_with('-') || address.contains("::") || address.contains(char::is_whitespace) {
        return invalid();
    }
    if let Some((scheme, rest)) = address.split_once("://") {
        if !["https", "ssh", "file"].contains(&scheme) {
            return invalid();
        }
        let host = rest.split('/').next().unwrap_or_default();
        if let Some((user, _)) = host.rsplit_once('@')
            && (scheme == "https" || user.contains(':'))
        {
            return Err("Leave passwords and tokens out of the address".into());
        }
        return Ok(());
    }
    // `user@host:path`, or a folder on this computer.
    if address.contains(':') || Path::new(address).is_absolute() {
        return Ok(());
    }
    invalid()
}

/// Nothing shaped like a token or a private key is ever committed.
fn check_secrets(file: &str, text: &str) -> Result<()> {
    const PREFIXES: [&str; 8] = [
        "ghp_",
        "gho_",
        "ghs_",
        "github_pat_",
        "glpat-",
        "sk-",
        "xoxb-",
        "AKIA",
    ];
    let token = text
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_' && c != '-')
        .any(|word| word.len() >= 20 && PREFIXES.iter().any(|p| word.starts_with(p)));
    if token || text.contains("PRIVATE KEY-----") {
        return Err(format!(
            "{file} seems to hold a token or private key. Remove it to sync again."
        ));
    }
    Ok(())
}

struct Repo {
    /// Brisa's configuration folder.
    config: PathBuf,
    git: PathBuf,
    /// The file this step reads and writes: `settings.json`, `projects.json`, `schemes.json` or `views-synced.json`.
    file: &'static str,
}

impl Repo {
    fn new(config: PathBuf) -> Self {
        Self::with_file(config, FILE)
    }

    fn with_file(config: PathBuf, file: &'static str) -> Self {
        let git = config.join("sync").join("repo.git");
        Repo { config, git, file }
    }

    /// Runs git without ever prompting: sign-in comes from the user's own setup.
    fn run(&self, args: &[&str], envs: &[(&str, &str)], input: Option<&str>) -> Result<String> {
        let mut command = crate::spawn::command("git");
        command
            .arg("--git-dir")
            .arg(&self.git)
            .args(args)
            .env_remove("GIT_DIR")
            .env_remove("GIT_WORK_TREE")
            .env_remove("GIT_INDEX_FILE")
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GCM_INTERACTIVE", "never")
            .env("GIT_ALLOW_PROTOCOL", "https:ssh:file")
            .envs(envs.iter().copied())
            .stdin(if input.is_some() {
                Stdio::piped()
            } else {
                Stdio::null()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = command.spawn().map_err(|e| format!("git: {e}"))?;
        if let (Some(input), Some(mut stdin)) = (input, child.stdin.take()) {
            std::io::Write::write_all(&mut stdin, input.as_bytes()).map_err(err)?;
        }
        let read = |pipe: Option<Box<dyn Read + Send>>| {
            thread::spawn(move || {
                let mut text = Vec::new();
                if let Some(mut pipe) = pipe {
                    let _ = pipe.read_to_end(&mut text);
                }
                String::from_utf8_lossy(&text).into_owned()
            })
        };
        let out = read(child.stdout.take().map(|p| Box::new(p) as _));
        let errors = read(child.stderr.take().map(|p| Box::new(p) as _));
        let started = Instant::now();
        let status = loop {
            if let Some(status) = child.try_wait().map_err(err)? {
                break status;
            }
            if started.elapsed() > TIMEOUT {
                let _ = child.kill();
                let _ = child.wait();
                return Err("The repository did not answer in time".into());
            }
            thread::sleep(Duration::from_millis(20));
        };
        let out = out.join().unwrap_or_default();
        if status.success() {
            Ok(out)
        } else {
            Err(errors.join().unwrap_or_default().trim().to_owned())
        }
    }

    fn git(&self, args: &[&str]) -> Result<String> {
        self.run(args, &[], None)
            .map(|out| out.trim_end().to_owned())
    }

    /// The commit a name points to, if it exists.
    fn commit_of(&self, name: &str) -> Option<String> {
        let name = format!("{name}^{{commit}}");
        self.git(&["rev-parse", "--verify", "-q", &name]).ok()
    }

    fn file_at(&self, commit: &str) -> Option<String> {
        let spec = format!("{commit}:{}", self.file);
        self.run(&["cat-file", "blob", &spec], &[], None).ok()
    }

    /// Creates the clone, or starts it over when the address changed.
    fn open(&self, address: &str) -> Result<()> {
        check_address(address)?;
        if self.git.exists() {
            if self.git(&["config", "remote.origin.url"]).ok().as_deref() == Some(address) {
                return Ok(());
            }
            fs::remove_dir_all(&self.git).map_err(err)?;
        }
        fs::create_dir_all(&self.git).map_err(err)?;
        self.git(&["init", "--bare", "--quiet"])?;
        self.git(&["config", "remote.origin.url", address])?;
        self.git(&[
            "config",
            "remote.origin.fetch",
            "+refs/heads/*:refs/remotes/origin/*",
        ])?;
        Ok(())
    }

    /// The repository's default branch, or `main` while it has none.
    fn branch(&self) -> Result<String> {
        let found = self.git(&["ls-remote", "--symref", "origin", "HEAD"])?;
        let branch = found
            .lines()
            .find_map(|line| line.strip_prefix("ref: refs/heads/"))
            .and_then(|line| line.split_whitespace().next())
            .unwrap_or("main")
            .to_owned();
        self.git(&["config", "brisa.branch", &branch])?;
        Ok(branch)
    }

    fn local(&self) -> Result<Option<String>> {
        if self.file == SCHEMES {
            let files = crate::schemes::read(&self.config)?;
            // None left is news only for a repository that has some.
            let synced = || self.commit_of(OURS).and_then(|tip| self.file_at(&tip));
            if files.is_empty() && synced().is_none() {
                return Ok(None);
            }
            return crate::schemes::bundle(&files).map(Some);
        }
        match fs::read_to_string(self.config.join(self.file)) {
            Ok(text) => Ok(Some(text)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("{}: {e}", self.file)),
        }
    }

    /// A commit holding `from`'s files with `settings.json` replaced by `text`.
    fn commit(
        &self,
        text: &str,
        from: Option<&str>,
        parents: &[&str],
        time: Option<i64>,
    ) -> Result<String> {
        check_secrets(self.file, text)?;
        let blob = self.run(&["hash-object", "-w", "--stdin"], &[], Some(text))?;
        let index = self.git.join("brisa-index");
        let _ = fs::remove_file(&index);
        let index = index.to_string_lossy().into_owned();
        let envs = [("GIT_INDEX_FILE", index.as_str())];
        if let Some(from) = from {
            self.run(&["read-tree", from], &envs, None)?;
        }
        let entry = format!("100644,{},{}", blob.trim(), self.file);
        self.run(
            &["update-index", "--add", "--cacheinfo", &entry],
            &envs,
            None,
        )?;
        let tree = self.run(&["write-tree"], &envs, None)?;

        let message = format!("Update {}", self.file);
        let mut args = vec!["commit-tree", tree.trim(), "-m", &message];
        for parent in parents {
            args.extend(["-p", parent]);
        }
        let date = time.map(|time| format!("@{time} +0000"));
        let mut envs = Vec::new();
        if let Some(date) = &date {
            envs.extend([
                ("GIT_AUTHOR_DATE", date.as_str()),
                ("GIT_COMMITTER_DATE", date.as_str()),
            ]);
        }
        if self.git(&["config", "user.email"]).is_err() {
            envs.extend([
                ("GIT_AUTHOR_NAME", "Brisa"),
                ("GIT_AUTHOR_EMAIL", "brisa@localhost"),
                ("GIT_COMMITTER_NAME", "Brisa"),
                ("GIT_COMMITTER_EMAIL", "brisa@localhost"),
            ]);
        }
        Ok(self.run(&args, &envs, None)?.trim().to_owned())
    }

    /// Commits this computer's changes, dated when the file was saved, even while offline.
    fn record(&self) -> Result<()> {
        let Some(tip) = self.commit_of(OURS) else {
            return Ok(());
        };
        let text = self.local()?.unwrap_or_default();
        if self.file_at(&tip).unwrap_or_default() == text {
            return Ok(());
        }
        let saved = if self.file == SCHEMES {
            crate::schemes::modified(&self.config)
        } else {
            fs::metadata(self.config.join(self.file))
                .and_then(|m| m.modified())
                .ok()
        };
        let saved = saved
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|time| time.as_secs() as i64);
        let commit = self.commit(&text, Some(&tip), &[&tip], saved)?;
        self.git(&["update-ref", OURS, &commit, &tip])?;
        Ok(())
    }

    fn changes(&self, base: &str, tip: &str) -> Result<Vec<Change>> {
        let range = format!("{base}..{tip}");
        let log = self.git(&["log", "--no-merges", "--format=%H %ct", &range])?;
        Ok(log
            .lines()
            .filter_map(|line| line.split_once(' '))
            .map(|(commit, time)| Change {
                time: time.parse().unwrap_or(0),
                before: self.file_at(&format!("{commit}^")),
                after: self.file_at(commit),
            })
            .collect())
    }

    fn fetch(&self, address: &str) -> Result<Fetched> {
        self.open(address)?;
        self.record()?;
        let branch = self.branch()?;
        self.git(&["fetch", "--quiet", "--prune", "origin"])?;
        let head = self.commit_of(&format!("refs/remotes/origin/{branch}"));
        let ours = self.commit_of(OURS);
        let base = match (&ours, &head) {
            (Some(ours), Some(head)) => self.git(&["merge-base", ours, head]).ok(),
            _ => None,
        };
        let (our_changes, their_changes) = match (&base, &ours, &head) {
            (Some(base), Some(ours), Some(head)) => {
                (self.changes(base, ours)?, self.changes(base, head)?)
            }
            _ => Default::default(),
        };
        Ok(Fetched {
            local: self.local()?,
            base: base.as_deref().and_then(|base| self.file_at(base)),
            theirs: head.as_deref().and_then(|head| self.file_at(head)),
            first: base.is_none(),
            head,
            our_changes,
            their_changes,
        })
    }

    /// Writes the merged settings here and pushes them. `false` means something changed meanwhile,
    /// on this computer or in the repository: fetch and merge again.
    fn apply(&self, expected: Option<&str>, merged: &str, head: Option<&str>) -> Result<bool> {
        if self.local()?.as_deref() != expected {
            return Ok(false);
        }
        check_secrets(self.file, merged)?;
        let ours = self.commit_of(OURS);
        let theirs = head.and_then(|head| self.file_at(head));
        let tip = match head {
            // Nothing of ours to add: follow the repository.
            Some(head) if theirs.as_deref() == Some(merged) => head.to_owned(),
            _ => {
                let parents: Vec<&str> = [ours.as_deref(), head].into_iter().flatten().collect();
                self.commit(merged, head.or(ours.as_deref()), &parents, None)?
            }
        };

        let first_time = ours.is_none();
        if expected != Some(merged) {
            if first_time
                && self.file == FILE
                && let Some(text) = expected
            {
                fs::write(self.config.join("settings.json.before-sync"), text).map_err(err)?;
            }
            if self.file == SCHEMES {
                crate::schemes::unbundle(&self.config, expected, merged)?;
            } else {
                write(&self.config, self.file, merged)?;
            }
        }
        self.git(&["update-ref", OURS, &tip])?;

        if Some(tip.as_str()) == head {
            return Ok(true);
        }
        let branch = self.git(&["config", "brisa.branch"])?;
        let spec = format!("{OURS}:refs/heads/{branch}");
        match self.git(&["push", "--quiet", "--no-verify", "origin", &spec]) {
            Ok(_) => Ok(true),
            Err(e) if e.contains("[rejected]") || e.contains("fetch first") => Ok(false),
            Err(e) => Err(e),
        }
    }
}

/// Through a temporary file, and through a symlink to wherever the file really is.
pub fn write(config: &Path, file: &str, text: &str) -> Result<()> {
    fs::create_dir_all(config).map_err(err)?;
    let path = config.join(file);
    let target = fs::canonicalize(&path).unwrap_or(path);
    let temporary = target.with_extension(format!("json.{}.sync.tmp", std::process::id()));
    fs::write(&temporary, text).map_err(err)?;
    fs::rename(&temporary, &target).map_err(err)
}

/// Runs a step away from the UI threads.
async fn step<T: Send + 'static>(
    file: Option<String>,
    work: impl FnOnce(Repo) -> Result<T> + Send + 'static,
) -> Result<T> {
    let file = match file.as_deref() {
        None | Some(FILE) => FILE,
        Some(PROJECTS) => PROJECTS,
        Some(SCHEMES) => SCHEMES,
        Some(VIEWS) => VIEWS,
        Some(S3) => S3,
        Some(other) => return Err(format!("{other} is not synced")),
    };
    let repo = Repo::with_file(crate::settings::folder()?, file);
    tauri::async_runtime::spawn_blocking(move || {
        // One step at a time, also across windows: two would move the same refs.
        let folder = repo.config.join("sync");
        fs::create_dir_all(&folder).map_err(err)?;
        let lock = fs::File::create(folder.join("lock")).map_err(err)?;
        lock.lock().map_err(err)?;
        work(repo)
    })
    .await
    .map_err(err)?
}

#[tauri::command]
pub async fn sync_fetch(address: String, file: Option<String>) -> Result<Fetched> {
    step(file, move |repo| repo.fetch(&address)).await
}

#[tauri::command]
pub async fn sync_apply(
    expected: Option<String>,
    merged: String,
    head: Option<String>,
    file: Option<String>,
) -> Result<bool> {
    step(file, move |repo| {
        repo.apply(expected.as_deref(), &merged, head.as_deref())
    })
    .await
}

const CONFIG: &str = "sync.json";

/// `sync.json`: whether sync is on and the repository, for this computer.
#[tauri::command]
pub async fn sync_config_read() -> Result<Option<String>> {
    match fs::read_to_string(crate::settings::folder()?.join(CONFIG)) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{CONFIG}: {e}")),
    }
}

#[tauri::command]
pub async fn sync_config_write(text: String) -> Result<()> {
    let folder = crate::settings::folder()?;
    fs::create_dir_all(&folder).map_err(err)?;
    fs::write(folder.join(CONFIG), text).map_err(err)
}

/// `projects.json`: the project list shared between computers (docs/sync/projects.md).
#[tauri::command]
pub async fn projects_read() -> Result<Option<String>> {
    Repo::with_file(crate::settings::folder()?, PROJECTS).local()
}

#[tauri::command]
pub async fn projects_write(text: String) -> Result<()> {
    check_secrets(PROJECTS, &text)?;
    write(&crate::settings::folder()?, PROJECTS, &text)
}

#[cfg(test)]
mod tests;
