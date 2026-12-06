//! Against real repositories in the temporary folder.

use super::{branches, changes, diff, log, run};
use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU32, Ordering},
};

struct Repo(PathBuf);

impl Repo {
    fn new() -> Repo {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("brisa-git-{}-{id}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let repo = Repo(dir);
        repo.git(&["init", "-q"]);
        repo.git(&["symbolic-ref", "HEAD", "refs/heads/main"]);
        for (key, value) in [
            ("user.name", "Test"),
            ("user.email", "test@example.com"),
            ("commit.gpgsign", "false"),
            ("core.hooksPath", ".git/hooks"),
        ] {
            repo.git(&["config", key, value]);
        }
        repo
    }
    fn root(&self) -> &str {
        self.0.to_str().unwrap()
    }
    fn git(&self, args: &[&str]) -> String {
        run::change(self.root(), args, None).unwrap()
    }
    fn write(&self, path: &str, content: &str) {
        let path = self.0.join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }
    fn commit_all(&self, message: &str) {
        self.git(&["add", "-A"]);
        self.git(&["commit", "-q", "-m", message]);
    }
    fn status(&self) -> Vec<(String, &'static str)> {
        let found = changes::overview(self.root()).unwrap();
        found
            .changes
            .into_iter()
            .map(|c| (c.path, c.kind))
            .collect()
    }
}

impl Drop for Repo {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn paths(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
}

#[test]
fn commits_only_the_selected_files() {
    let repo = Repo::new();
    repo.write("a.txt", "a");
    repo.write("b c.txt", "b");
    repo.write("gone.txt", "x");
    repo.write("old.txt", "the same long enough content\n");
    repo.commit_all("first");
    repo.write("a.txt", "a2");
    repo.write("b c.txt", "b2");
    repo.write("*.txt", "a file named like a pattern");
    repo.write("new/file.txt", "n");
    repo.write(".idea/x.xml", "ide");
    fs::remove_file(repo.0.join("gone.txt")).unwrap();
    repo.git(&["mv", "old.txt", "renamed.txt"]);
    // Staged by hand, but not selected: it must stay staged and uncommitted.
    repo.git(&["add", "a.txt"]);

    let selected = paths(&["b c.txt", "*.txt", "gone.txt", "renamed.txt"]);
    changes::commit(repo.root(), &selected, &[], "second", false).unwrap();

    assert_eq!(
        repo.status(),
        [
            ("a.txt".into(), "modified"),
            ("new/file.txt".into(), "untracked")
        ]
    );
    let committed = repo.git(&["show", "--name-status", "--format=", "-M", "HEAD"]);
    assert_eq!(
        committed.lines().collect::<Vec<_>>(),
        [
            "A\t*.txt",
            "M\tb c.txt",
            "D\tgone.txt",
            "R100\told.txt\trenamed.txt"
        ]
    );
}

#[test]
fn amends_the_message_without_taking_changes() {
    let repo = Repo::new();
    repo.write("a.txt", "a");
    repo.commit_all("frist");
    repo.write("a.txt", "a2");
    repo.git(&["add", "a.txt"]);

    assert!(changes::commit(repo.root(), &[], &[], "nothing selected", false).is_err());
    changes::commit(repo.root(), &[], &[], "first", true).unwrap();

    assert_eq!(repo.git(&["log", "--format=%s"]), "first\n");
    assert_eq!(repo.git(&["show", "HEAD:a.txt"]), "a");
    assert_eq!(repo.status(), [("a.txt".into(), "modified")]);
}

#[test]
fn a_failing_hook_keeps_the_work() {
    use std::os::unix::fs::PermissionsExt;
    let repo = Repo::new();
    repo.write("a.txt", "a");
    repo.commit_all("first");
    repo.write(".git/hooks/pre-commit", "#!/bin/sh\necho no way\nexit 1\n");
    let hook = repo.0.join(".git/hooks/pre-commit");
    fs::set_permissions(hook, fs::Permissions::from_mode(0o755)).unwrap();
    repo.write("a.txt", "a2");

    let error = changes::commit(repo.root(), &paths(&["a.txt"]), &[], "second", false).unwrap_err();

    assert!(error.contains("no way"), "{error}");
    assert_eq!(repo.status(), [("a.txt".into(), "modified")]);
}

#[test]
fn logs_and_guards_unique_commits() {
    let repo = Repo::new();
    assert!(log::log(repo.root(), 10, None).unwrap().is_empty());
    repo.write("a.txt", "a");
    repo.commit_all("first");
    repo.git(&["switch", "-q", "-c", "topic"]);
    repo.write("a.txt", "t");
    repo.commit_all("on topic");
    repo.git(&["switch", "-q", "main"]);
    repo.git(&["branch", "merged"]);

    let found = log::log(repo.root(), 10, None).unwrap();
    assert_eq!(found[0].subject, "on topic");
    assert_eq!(found[0].parents, [found[1].hash.clone()]);
    assert!(found[1].refs.contains(&"refs/heads/main".into()));
    assert_eq!(
        log::log(repo.root(), 10, Some("main".into()))
            .unwrap()
            .len(),
        1
    );

    let names: Vec<String> = branches::list(repo.root())
        .unwrap()
        .into_iter()
        .map(|r| r.name)
        .collect();
    assert_eq!(names, ["main", "merged", "topic"]);

    assert_eq!(branches::unique(repo.root(), "topic").unwrap(), 1);
    assert!(branches::delete(repo.root(), "topic", false).is_err());
    branches::delete(repo.root(), "merged", false).unwrap();
    branches::delete(repo.root(), "topic", true).unwrap();
}

#[test]
fn reports_a_merge_with_conflicts() {
    let repo = Repo::new();
    repo.write("a.txt", "a\n");
    repo.commit_all("first");
    repo.git(&["switch", "-q", "-c", "topic"]);
    repo.write("a.txt", "theirs\n");
    repo.commit_all("theirs");
    repo.git(&["switch", "-q", "main"]);
    repo.write("a.txt", "ours\n");
    repo.commit_all("ours");
    assert!(run::change(repo.root(), &["merge", "topic"], None).is_err());

    let found = changes::overview(repo.root()).unwrap();
    assert_eq!(found.operation, Some("merge"));
    assert_eq!(repo.status(), [("a.txt".into(), "conflict")]);
    assert!(changes::commit(repo.root(), &paths(&["a.txt"]), &[], "m", false).is_err());

    repo.write("a.txt", "both\n");
    repo.git(&["add", "a.txt"]);
    changes::commit(repo.root(), &paths(&["a.txt"]), &[], "merged", false).unwrap();
    assert!(changes::overview(repo.root()).unwrap().operation.is_none());
}

#[test]
fn commits_only_the_chosen_hunks() {
    let repo = Repo::new();
    let lines = |first: &str, last: &str| {
        let middle: String = (0..20).map(|n| format!("line {n}\n")).collect();
        format!("{first}\n{middle}{last}\n")
    };
    repo.write("a.txt", &lines("one", "two"));
    repo.write("whole.txt", "w\n");
    repo.write("other.txt", "o\n");
    repo.commit_all("first");
    repo.write("a.txt", &lines("ONE", "TWO"));
    repo.write("whole.txt", "W\n");
    repo.write("other.txt", "O\n");
    repo.git(&["add", "other.txt"]);

    let found = changes::overview(repo.root()).unwrap();
    let change = found.changes.iter().find(|c| c.path == "a.txt").unwrap();
    let bytes = diff::working(repo.root(), change).unwrap();
    let hunks = diff::split(&bytes).hunks;
    assert_eq!(hunks.len(), 2);
    let part = changes::Part {
        path: "a.txt".into(),
        hunks: vec![hunks[1].0.clone()],
    };
    changes::commit(repo.root(), &paths(&["whole.txt"]), &[part], "part", false).unwrap();

    assert_eq!(repo.git(&["show", "HEAD:a.txt"]), lines("one", "TWO"));
    assert_eq!(repo.git(&["show", "HEAD:whole.txt"]), "W\n");
    assert_eq!(repo.git(&["show", "HEAD:other.txt"]), "o\n");
    // The rest is still on disk and uncommitted; what was staged elsewhere still is.
    assert_eq!(
        fs::read_to_string(repo.0.join("a.txt")).unwrap(),
        lines("ONE", "TWO")
    );
    assert_eq!(
        repo.git(&["diff", "--cached", "--name-only"]),
        "other.txt\n"
    );
    assert_eq!(repo.git(&["diff", "--name-only"]), "a.txt\n");

    // A hunk that no longer exists commits nothing.
    let stale = changes::Part {
        path: "a.txt".into(),
        hunks: vec![hunks[1].0.clone()],
    };
    assert!(changes::commit(repo.root(), &[], &[stale], "no", false).is_err());
    assert_eq!(repo.git(&["log", "--format=%s"]), "part\nfirst\n");
}

#[test]
fn describes_a_commit() {
    let repo = Repo::new();
    repo.write("a.txt", "a\n");
    repo.commit_all("first\n\nwith a body");
    let found = diff::details(repo.root(), "HEAD".into()).unwrap();
    assert_eq!(found.files.len(), 1);
    assert_eq!(found.files[0].kind, "added");
}
