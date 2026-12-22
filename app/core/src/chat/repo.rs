//! The local copy of a chat repository, a bare one, and what goes between it and GitHub. Branches that were checked are
//! under `refs/seen/`; what was just fetched is under `refs/new/`.

use std::{
    collections::BTreeMap,
    fs,
    io::Write as _,
    path::{Path, PathBuf},
    process::Stdio,
};

type Result<T> = std::result::Result<T, String>;
/// Paths and the ids of their contents.
pub type Tree = BTreeMap<String, String>;

pub struct Repo {
    dir: PathBuf,
    /// How to sign in, as arguments of git.
    auth: Vec<String>,
}

#[derive(Debug, Default)]
pub struct Remote {
    /// The default branch, which may not exist yet.
    pub head: Option<String>,
    pub branches: BTreeMap<String, String>,
}

#[derive(Debug, Clone)]
pub struct Push {
    pub branch: String,
    /// `None` deletes the branch.
    pub commit: Option<String>,
    /// What GitHub must still have there, or nothing: someone else's change is never lost.
    pub expect: Option<String>,
}

/// Larger files are not downloaded. No message comes close.
const MOST: &str = "--filter=blob:limit=1m";

impl Repo {
    pub fn open(dir: &Path, url: &str, auth: Vec<String>) -> Result<Self> {
        let repo = Self { dir: dir.to_owned(), auth };
        if !dir.join("HEAD").exists() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
            repo.git(&["init", "--bare", "--quiet"], None)?;
        }
        if repo.git(&["config", "remote.origin.url"], None).is_ok_and(|now| now.trim() == url) {
            return Ok(repo);
        }
        repo.git(&["config", "remote.origin.url", url], None)?;
        Ok(repo)
    }

    fn run(&self, args: &[&str], input: Option<&[u8]>, online: bool) -> Result<Vec<u8>> {
        let mut command = crate::spawn::command("git");
        command.arg("--git-dir").arg(&self.dir);
        if online {
            command.args(&self.auth);
        } else {
            // What was left out for its size is not fetched later either.
            command.args(["-c", "protocol.allow=never"]);
        }
        let mut child = command
            .args(args)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_INDEX_FILE", self.dir.join("brisa-index"))
            // Nothing about the user goes into a commit, nor does the time zone.
            .env("GIT_AUTHOR_NAME", "Brisa")
            .env("GIT_AUTHOR_EMAIL", "brisa@localhost")
            .env("GIT_COMMITTER_NAME", "Brisa")
            .env("GIT_COMMITTER_EMAIL", "brisa@localhost")
            .env("TZ", "UTC")
            .env("LC_ALL", "C")
            .stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("git: {e}"))?;
        // Apart, since both pipes can fill up.
        let writer = child.stdin.take().zip(input.map(<[u8]>::to_vec)).map(|(mut stdin, input)| {
            std::thread::spawn(move || {
                let _ = stdin.write_all(&input);
            })
        });
        let output = child.wait_with_output().map_err(|e| e.to_string())?;
        if let Some(writer) = writer {
            let _ = writer.join();
        }
        if output.status.success() {
            return Ok(output.stdout);
        }
        let mut said = String::from_utf8_lossy(&output.stderr).trim().to_owned();
        if args[0] == "push" {
            said = format!("{}\n{said}", String::from_utf8_lossy(&output.stdout));
        }
        Err(said)
    }

    fn git(&self, args: &[&str], input: Option<&[u8]>) -> Result<String> {
        self.run(args, input, false).map(|out| String::from_utf8_lossy(&out).trim().to_owned())
    }

    pub fn remote(&self) -> Result<Remote> {
        let out = self.run(&["ls-remote", "--symref", "origin", "HEAD", "refs/heads/*"], None, true)?;
        let mut remote = Remote::default();
        for line in String::from_utf8_lossy(&out).lines() {
            let Some((what, name)) = line.split_once('\t') else { continue };
            if let Some(branch) = what.strip_prefix("ref: refs/heads/") {
                remote.head = Some(branch.to_owned());
            } else if let Some(branch) = name.strip_prefix("refs/heads/") {
                remote.branches.insert(branch.to_owned(), what.to_owned());
            }
        }
        Ok(remote)
    }

    pub fn fetch(&self, branches: &[String]) -> Result<()> {
        if branches.is_empty() {
            return Ok(());
        }
        let specs = branches.iter().map(|b| format!("+refs/heads/{b}:refs/new/{b}"));
        let mut args = vec!["fetch".into(), "--quiet".into(), "--no-tags".into(), "--no-write-fetch-head".into(), MOST.into(), "origin".into()];
        args.extend(specs);
        self.run(&args.iter().map(String::as_str).collect::<Vec<_>>(), None, true).map(drop)
    }

    fn commit_of(&self, name: &str) -> Option<String> {
        self.git(&["rev-parse", "--verify", "--quiet", &format!("{name}^{{commit}}")], None).ok()
    }

    pub fn fetched(&self, branch: &str) -> Option<String> {
        self.commit_of(&format!("refs/new/{branch}"))
    }

    /// Every branch that was checked, with its commit.
    pub fn seen(&self) -> Result<BTreeMap<String, String>> {
        let out = self.git(&["for-each-ref", "--format=%(objectname) %(refname)", "refs/seen/"], None)?;
        Ok(out
            .lines()
            .filter_map(|line| line.split_once(' '))
            .filter_map(|(commit, name)| Some((name.strip_prefix("refs/seen/")?.to_owned(), commit.to_owned())))
            .collect())
    }

    pub fn see(&self, branch: &str, commit: Option<&str>) -> Result<()> {
        let name = format!("refs/seen/{branch}");
        match commit {
            Some(commit) => self.git(&["update-ref", &name, commit], None),
            None => self.git(&["update-ref", "-d", &name], None),
        }
        .map(drop)
    }

    pub fn tree(&self, commit: &str) -> Result<Tree> {
        let out = self.git(&["ls-tree", "-r", "-z", commit], None)?;
        Ok(out
            .split('\0')
            .filter_map(|line| line.split_once('\t'))
            .filter_map(|(about, path)| Some((path.to_owned(), about.split(' ').nth(2)?.to_owned())))
            .collect())
    }

    /// The contents of each, in order, or `None` for one that was left out.
    pub fn read(&self, ids: &[String]) -> Result<Vec<Option<Vec<u8>>>> {
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        let out = self.run(&["cat-file", "--batch"], Some((ids.join("\n") + "\n").as_bytes()), false)?;
        let mut rest = &out[..];
        let mut all = Vec::new();
        while let Some(end) = rest.iter().position(|b| *b == b'\n') {
            let head = String::from_utf8_lossy(&rest[..end]).into_owned();
            rest = &rest[end + 1..];
            let size = head.split(' ').nth(2).and_then(|size| size.parse::<usize>().ok());
            all.push(match size.filter(|size| *size < rest.len()) {
                Some(size) => {
                    let text = rest[..size].to_vec();
                    rest = &rest[size + 1..];
                    Some(text)
                }
                None => None,
            });
        }
        if all.len() != ids.len() {
            return Err("The copy of the chat is damaged".into());
        }
        Ok(all)
    }

    pub fn read_one(&self, tree: &Tree, path: &str) -> Option<Vec<u8>> {
        self.read(&[tree.get(path)?.clone()]).ok()?.pop()?
    }

    pub fn write(&self, content: &[u8]) -> Result<String> {
        self.git(&["hash-object", "-w", "--stdin"], Some(content))
    }

    pub fn commit(&self, tree: &Tree, parent: Option<&str>) -> Result<String> {
        self.git(&["read-tree", "--empty"], None)?;
        let list: String = tree.iter().map(|(path, id)| format!("100644 {id}\t{path}\n")).collect();
        self.git(&["update-index", "--add", "--index-info"], Some(list.as_bytes()))?;
        let id = self.git(&["write-tree"], None)?;
        let mut args = vec!["commit-tree", &id, "-m", "Brisa chat"];
        if let Some(parent) = parent {
            args.extend(["-p", parent]);
        }
        self.git(&args, None)
    }

    fn push_args(pushes: &[Push]) -> Vec<String> {
        let mut args = vec!["push".into(), "--porcelain".into(), "--no-verify".into()];
        args.extend(pushes.iter().map(|p| format!("--force-with-lease=refs/heads/{}:{}", p.branch, p.expect.as_deref().unwrap_or_default())));
        args.push("origin".into());
        args.extend(pushes.iter().map(|p| format!("{}:refs/heads/{}", p.commit.as_deref().unwrap_or_default(), p.branch)));
        args
    }

    /// Whether each arrived. One that did not met another change, or a rule of the repository.
    pub fn push(&self, pushes: &[Push]) -> Result<Vec<bool>> {
        if pushes.is_empty() {
            return Ok(Vec::new());
        }
        let args = Self::push_args(pushes);
        let (out, failed) = match self.run(&args.iter().map(String::as_str).collect::<Vec<_>>(), None, true) {
            Ok(out) => (String::from_utf8_lossy(&out).into_owned(), false),
            Err(said) => (said, true),
        };
        let told: BTreeMap<&str, bool> = out
            .lines()
            .filter_map(|line| {
                let mut parts = line.split('\t');
                let flag = parts.next()?;
                Some((parts.next()?.rsplit_once(":refs/heads/")?.1, flag != "!"))
            })
            .collect();
        if failed && told.is_empty() {
            return Err(out.trim().to_owned());
        }
        Ok(pushes.iter().map(|p| told.get(p.branch.as_str()).copied().unwrap_or(false)).collect())
    }

    /// Pushes without waiting for it, for when the app is closing.
    pub fn push_and_go(&self, pushes: &[Push]) {
        let _ = crate::spawn::command("git")
            .arg("--git-dir")
            .arg(&self.dir)
            .args(&self.auth)
            .args(Self::push_args(pushes))
            .env("GIT_TERMINAL_PROMPT", "0")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
    }

    /// Drops what no branch has anymore, such as messages that disappeared.
    pub fn tidy(&self) -> Result<()> {
        let fetched = self.git(&["for-each-ref", "--format=delete %(refname)", "refs/new/"], None)?;
        if !fetched.is_empty() {
            self.git(&["update-ref", "--stdin"], Some((fetched + "\n").as_bytes()))?;
        }
        self.git(&["gc", "--quiet", "--prune=now"], None).map(drop)
    }
}
