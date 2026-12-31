//! Against real repositories in the temporary folder.

use super::{branches, changes, diff, history, log, run, sync};
use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU32, Ordering},
};

// The folder name has a space and a quote, which the commands git runs must survive.
struct Repo(PathBuf);

impl Repo {
    fn new() -> Repo {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("brisa git's {}-{id}", std::process::id()));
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
fn a_renamed_file_does_not_hide_one_that_is_gone() {
    let repo = Repo::new();
    repo.write("a.txt", "one\ntwo\nthree\n");
    repo.commit_all("first");
    repo.git(&["mv", "a.txt", "b.txt"]);
    let error = changes::commit(repo.root(), &paths(&["b.txt", "gone.txt"]), &[], "Move", false).unwrap_err();
    assert!(error.contains("moved on"), "{error}");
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

#[test]
fn reads_a_file_as_a_commit_left_it() {
    let repo = Repo::new();
    repo.write("src/a.txt", "old\n");
    repo.commit_all("first");
    repo.write("src/a.txt", "new\n");
    repo.commit_all("second");
    let inside = format!("{}/src", repo.root());
    assert_eq!(diff::text_at(&inside, "HEAD~1".into(), "src/a.txt").unwrap(), "old\n");
    assert_eq!(diff::text_at(repo.root(), "HEAD".into(), "src/a.txt").unwrap(), "new\n");
    assert!(diff::text_at(repo.root(), "HEAD".into(), "gone.txt").is_err());
    assert!(diff::text_at(repo.root(), "--help".into(), "src/a.txt").is_err());
}

fn step(hash: &str, action: &str, message: Option<&str>) -> history::Step {
    history::Step {
        hash: hash.into(),
        action: action.into(),
        message: message.map(Into::into),
    }
}

/// Commits `a` to `e`, each adding its own file.
fn five(repo: &Repo) -> Vec<String> {
    for name in ["a", "b", "c", "d", "e"] {
        repo.write(name, name);
        repo.commit_all(name);
    }
    let list = repo.git(&["rev-list", "--reverse", "HEAD"]);
    list.lines().map(Into::into).collect()
}

fn subjects(repo: &Repo) -> String {
    repo.git(&["log", "--reverse", "--format=%s"])
}

#[test]
fn rebases_interactively_and_keeps_uncommitted_work() {
    let repo = Repo::new();
    let commits = five(&repo);
    repo.write("a", "uncommitted");
    let plan = history::plan(repo.root(), None, Some(commits[1].clone())).unwrap();
    assert_eq!(plan.base.as_deref(), Some(commits[0].as_str()));
    assert_eq!(plan.commits.len(), 4);

    let steps = [
        step(&commits[2], "reword", Some("C, reworded")),
        step(&commits[1], "pick", Some("b and e")),
        step(&commits[4], "squash", None),
        step(&commits[3], "drop", None),
    ];
    let outcome = history::rebase(repo.root(), plan.base, &plan.head, &steps).unwrap();

    assert!(!outcome.stopped, "{outcome:?}");
    assert_eq!(subjects(&repo), "a\nC, reworded\nb and e\n");
    assert_eq!(repo.git(&["ls-files"]), "a\nb\nc\ne\n");
    assert_eq!(repo.status(), [("a".into(), "modified")]);
}

#[test]
fn refuses_a_stale_or_impossible_rebase() {
    let repo = Repo::new();
    let commits = five(&repo);
    let plan = history::plan(repo.root(), None, Some(commits[3].clone())).unwrap();
    let squash = [
        step(&commits[3], "squash", None),
        step(&commits[4], "pick", None),
    ];
    assert!(history::rebase(repo.root(), plan.base.clone(), &plan.head, &squash).is_err());
    repo.write("f", "f");
    repo.commit_all("f");
    let picks = [
        step(&commits[3], "pick", None),
        step(&commits[4], "pick", None),
    ];
    assert!(history::rebase(repo.root(), plan.base, &plan.head, &picks).is_err());
    assert_eq!(subjects(&repo), "a\nb\nc\nd\ne\nf\n");
}

#[test]
fn stops_on_conflicts_then_continues_or_aborts() {
    let repo = Repo::new();
    repo.write("a", "base\n");
    repo.commit_all("base");
    repo.git(&["switch", "-q", "-c", "topic"]);
    repo.write("a", "topic\n");
    repo.commit_all("topic");
    repo.git(&["switch", "-q", "main"]);
    repo.write("a", "main\n");
    repo.commit_all("main");
    repo.git(&["switch", "-q", "topic"]);

    let plan = history::plan(repo.root(), Some("main".into()), None).unwrap();
    let steps = [step(&plan.commits[0].hash, "pick", None)];
    let run_it = || history::rebase(repo.root(), plan.base.clone(), &plan.head, &steps).unwrap();
    assert!(run_it().stopped);
    assert_eq!(repo.status(), [("a".into(), "conflict")]);
    history::step(repo.root(), "abort").unwrap();
    assert_eq!(subjects(&repo), "base\ntopic\n");

    assert!(run_it().stopped);
    assert!(history::resolve_file(repo.root(), "a", "edited").is_err());
    history::resolve_file(repo.root(), "a", "theirs").unwrap();
    assert!(!history::step(repo.root(), "continue").unwrap().stopped);
    assert_eq!(subjects(&repo), "base\nmain\ntopic\n");
}

/// `main` with a conflict in each file, stopped while merging `topic`.
fn conflicted(base: &[(&str, &str)], ours: &[(&str, &str)], theirs: &[(&str, &str)]) -> Repo {
    let repo = Repo::new();
    let set = |files: &[(&str, &str)], message: &str| {
        repo.git(&["rm", "-rfq", "--ignore-unmatch", "."]);
        files.iter().for_each(|(path, text)| repo.write(path, text));
        repo.write("same", "same");
        repo.commit_all(message);
    };
    set(base, "base");
    repo.git(&["switch", "-q", "-c", "topic"]);
    set(theirs, "topic work");
    repo.git(&["switch", "-q", "main"]);
    set(ours, "main work");
    assert!(run::change(repo.root(), &["merge", "topic"], None).is_err());
    repo
}

#[test]
fn reads_the_versions_of_a_conflict_and_saves_the_result() {
    let repo = conflicted(
        &[("a b.txt", "1\nbase\n")],
        &[("a b.txt", "1\nours\n")],
        &[("a b.txt", "1\ntheirs\n")],
    );
    let found = history::conflict(repo.root(), "a b.txt").unwrap();
    assert_eq!(found.base.as_deref(), Some("1\nbase\n"));
    assert_eq!(found.ours.as_deref(), Some("1\nours\n"));
    assert_eq!(found.theirs.as_deref(), Some("1\ntheirs\n"));
    assert!(!found.binary && !found.edited);
    assert_eq!(
        (found.ours_name.as_str(), found.theirs_name.as_str()),
        ("main", "topic")
    );

    repo.write("a b.txt", "1\nby hand\n");
    assert!(history::conflict(repo.root(), "a b.txt").unwrap().edited);

    assert!(history::save_merge(repo.root(), "a b.txt", "another", "x").is_err());
    history::save_merge(repo.root(), "a b.txt", &found.key, "1\nboth\n").unwrap();
    assert_eq!(repo.git(&["show", ":a b.txt"]), "1\nboth\n");
    assert!(history::conflict(repo.root(), "a b.txt").is_err());
    assert!(!history::step(repo.root(), "continue").unwrap().stopped);
    assert_eq!(repo.git(&["show", "HEAD:a b.txt"]), "1\nboth\n");
}

#[test]
fn tells_binary_deleted_and_added_conflicts_apart() {
    let repo = conflicted(
        &[("bin", "\0base"), ("gone", "base\n")],
        &[("bin", "\0ours"), ("new", "ours\n")],
        &[("bin", "\0theirs"), ("gone", "theirs\n"), ("new", "theirs\n")],
    );
    let bin = history::conflict(repo.root(), "bin").unwrap();
    assert!(bin.binary);
    assert_eq!((bin.ours.as_deref(), bin.ours_size), (Some("·ours"), Some(5)));
    let theirs = history::conflict_bytes(repo.root(), "bin", false).unwrap();
    assert_eq!(theirs, b"\0theirs");
    assert!(history::conflict_bytes(repo.root(), "gone", true).is_err());
    let gone = history::conflict(repo.root(), "gone").unwrap();
    assert!(gone.ours.is_none() && gone.theirs.is_some() && !gone.binary);
    let new = history::conflict(repo.root(), "new").unwrap();
    assert!(new.base.is_none() && new.ours.is_some() && new.theirs.is_some());
    history::resolve_file(repo.root(), "gone", "ours").unwrap();
    assert!(!repo.0.join("gone").exists());
}

#[test]
fn names_the_sides_of_a_rebase_and_a_stash() {
    let repo = Repo::new();
    repo.write("a", "base\n");
    repo.commit_all("base");
    repo.write("a", "stashed\n");
    repo.git(&["stash"]);
    repo.git(&["switch", "-q", "-c", "topic"]);
    repo.write("a", "topic\n");
    repo.commit_all("topic work");
    repo.git(&["switch", "-q", "main"]);
    repo.write("a", "main\n");
    repo.commit_all("main work");
    assert!(run::change(repo.root(), &["stash", "apply"], None).is_err());
    let names = |repo: &Repo| {
        let found = history::conflict(repo.root(), "a").unwrap();
        (found.ours_name, found.theirs_name)
    };
    assert_eq!(names(&repo), ("main".into(), "stashed changes".into()));
    repo.git(&["reset", "-q", "--hard"]);
    assert!(run::change(repo.root(), &["rebase", "main", "topic"], None).is_err());
    let (ours, theirs) = names(&repo);
    assert_eq!(ours, "main");
    assert!(theirs.ends_with(" topic work"), "{theirs}");
}

#[test]
fn picks_reverts_and_resets_without_losing_work() {
    let repo = Repo::new();
    let commits = five(&repo);
    history::apply(repo.root(), true, vec![commits[4].clone()]).unwrap();
    assert_eq!(repo.git(&["ls-files"]), "a\nb\nc\nd\n");

    repo.write("a", "uncommitted");
    repo.write("new", "untracked");
    assert!(history::reset(repo.root(), &commits[0], "hard").unwrap());
    assert_eq!(subjects(&repo), "a\n");
    history::apply(repo.root(), false, vec![commits[2].clone()]).unwrap();
    assert_eq!(subjects(&repo), "a\nc\n");
    repo.git(&["stash", "pop"]);
    assert_eq!(
        repo.status(),
        [("a".into(), "modified"), ("new".into(), "untracked")]
    );
}

#[test]
fn plans_a_push() {
    let remote = Repo::new();
    remote.git(&["config", "receive.denyCurrentBranch", "ignore"]);
    remote.git(&["symbolic-ref", "HEAD", "refs/heads/unused"]);
    let repo = Repo::new();
    repo.write("a", "a");
    repo.commit_all("a");
    repo.git(&["remote", "add", "origin", remote.root()]);

    let plan = sync::push_plan(repo.root()).unwrap();
    assert!(plan.new);
    assert_eq!(plan.commits, ["a"]);
    repo.git(&["push", "-q", "origin", "main"]);
    repo.git(&["commit", "-q", "--amend", "-m", "a2"]);
    let plan = sync::push_plan(repo.root()).unwrap();
    assert_eq!((plan.new, plan.behind), (false, 1));
}

#[test]
fn checkout_fast_forwards_a_branch_that_is_behind() {
    let origin = Repo::new();
    origin.write("a.txt", "1");
    origin.commit_all("first");
    origin.git(&["branch", "side"]);
    let repo = Repo::new();
    repo.git(&["remote", "add", "origin", origin.root()]);
    repo.git(&["fetch", "-q", "origin"]);
    let head = || repo.git(&["rev-parse", "HEAD"]);
    let tip = |name: &str| repo.git(&["rev-parse", name]);
    let advance = |message: &str| {
        origin.git(&["switch", "-q", "side"]);
        origin.write("a.txt", message);
        origin.commit_all(message);
        repo.git(&["fetch", "-q", "origin"]);
    };

    // A new local branch tracks the remote one.
    assert_eq!(
        branches::checkout(repo.root(), Some("origin"), "side", Default::default()),
        Ok(None)
    );
    assert_eq!(head(), tip("origin/side"));

    // Behind: checking out the remote branch, even while on the local one, catches up.
    advance("2");
    assert_eq!(
        branches::checkout(repo.root(), Some("origin"), "side", Default::default()),
        Ok(None)
    );
    assert_eq!(head(), tip("origin/side"));

    // So does checking out the local branch.
    repo.git(&["switch", "-q", "-c", "other"]);
    advance("3");
    assert_eq!(
        branches::checkout(repo.root(), None, "side", Default::default()),
        Ok(None)
    );
    assert_eq!(head(), tip("origin/side"));

    // Uncommitted work in the way is kept, and the note says why nothing moved.
    advance("4");
    repo.write("a.txt", "mine");
    let note = branches::checkout(repo.root(), None, "side", Default::default())
        .unwrap()
        .unwrap();
    assert!(note.contains("could not be updated"), "{note}");
    assert_eq!(fs::read_to_string(repo.0.join("a.txt")).unwrap(), "mine");

    // Diverged branches are left alone.
    repo.commit_all("local");
    let before = head();
    let note = branches::checkout(repo.root(), None, "side", Default::default())
        .unwrap()
        .unwrap();
    assert!(note.contains("Use Pull"), "{note}");
    assert_eq!(head(), before);
}

#[test]
fn stages_unstages_and_restores_one_file() {
    let repo = Repo::new();
    repo.write("a.txt", "a");
    repo.write("old.txt", "the same long enough content\n");
    repo.commit_all("first");
    repo.write("a.txt", "a2");
    repo.write("new.txt", "n");
    let flags = |path: &str| {
        let found = changes::overview(repo.root()).unwrap();
        let change = found.changes.into_iter().find(|c| c.path == path).unwrap();
        (change.staged, change.unstaged)
    };

    assert_eq!(flags("a.txt"), (false, true));
    changes::stage(repo.root(), "a.txt", true).unwrap();
    assert_eq!(flags("a.txt"), (true, false));
    changes::stage(repo.root(), "a.txt", false).unwrap();
    assert_eq!(flags("a.txt"), (false, true));

    assert!(changes::restore(repo.root(), "new.txt").is_err());
    changes::stage(repo.root(), "new.txt", true).unwrap();
    changes::restore(repo.root(), "new.txt").unwrap();
    assert!(!repo.0.join("new.txt").exists());

    changes::stage(repo.root(), "a.txt", true).unwrap();
    changes::restore(repo.root(), "a.txt").unwrap();
    repo.git(&["mv", "old.txt", "moved.txt"]);
    changes::restore(repo.root(), "moved.txt").unwrap();
    assert!(repo.0.join("old.txt").exists());
    assert_eq!(fs::read_to_string(repo.0.join("a.txt")).unwrap(), "a");
    assert!(repo.status().is_empty());
}

#[test]
fn checkout_stashes_discards_or_forces() {
    use branches::Mode;
    let repo = Repo::new();
    repo.write("a.txt", "a");
    repo.commit_all("first");
    repo.git(&["switch", "-q", "-c", "other"]);
    repo.write("a.txt", "theirs");
    repo.write("new.txt", "theirs");
    repo.commit_all("second");
    repo.git(&["switch", "-q", "main"]);
    let go = |mode| branches::checkout(repo.root(), None, "other", mode);
    let text = |path: &str| fs::read_to_string(repo.0.join(path)).unwrap();

    repo.write("a.txt", "mine");
    repo.write("new.txt", "mine");
    assert!(go(Mode::Keep).is_err());
    // A new file in the way stops a discard before anything is lost.
    assert!(go(Mode::Discard).unwrap_err().contains("untracked"));
    assert_eq!(text("a.txt"), "mine");

    go(Mode::Stash).unwrap();
    assert_eq!(
        (text("a.txt"), text("new.txt")),
        ("theirs".into(), "theirs".into())
    );
    repo.git(&["switch", "-q", "main"]);
    repo.git(&["stash", "pop", "-q"]);
    assert_eq!(text("new.txt"), "mine");

    go(Mode::Force).unwrap();
    assert_eq!(text("new.txt"), "theirs");
    repo.git(&["switch", "-q", "main"]);
    repo.write("a.txt", "mine");
    go(Mode::Discard).unwrap();
    assert_eq!(text("a.txt"), "theirs");
}

#[test]
fn lists_a_files_history_across_a_rename() {
    let repo = Repo::new();
    repo.write("dir/a *.txt", "one\ntwo\nthree\n");
    repo.commit_all("first");
    repo.git(&["mv", "dir/a *.txt", "dir/b.txt"]);
    repo.commit_all("rename");
    repo.write("other.txt", "x");
    repo.commit_all("unrelated");
    repo.write("dir/b.txt", "one\ntwo\nthree\nfour\n");
    repo.commit_all("third");

    let found = log::file_log(&format!("{}/dir/b.txt", repo.root()), 100).unwrap();
    let rows: Vec<_> = found
        .iter()
        .map(|r| (r.subject.as_str(), r.path.as_str(), r.old.as_deref()))
        .collect();
    assert_eq!(
        rows,
        [
            ("third", "dir/b.txt", None),
            ("rename", "dir/b.txt", Some("dir/a *.txt")),
            ("first", "dir/a *.txt", None),
        ]
    );
}

#[test]
fn renames_in_git_what_git_tracks() {
    let repo = Repo::new();
    repo.write("src/a.txt", "the same long enough content\n");
    repo.commit_all("first");
    repo.write("new.txt", "n");
    let path = |p: &str| format!("{}/{p}", repo.root());
    let rename = |from: &str, to: &str| crate::files::rename(repo.root(), &path(from), to);

    assert_eq!(rename("src/a.txt", "b.txt").unwrap(), path("src/b.txt"));
    rename("src", "lib").unwrap();
    rename("lib", "Lib").unwrap();
    rename("new.txt", "other.txt").unwrap();
    assert!(rename("other.txt", "Lib").is_err());
    assert!(rename("other.txt", "Lib/c.txt").is_err());

    assert_eq!(
        repo.git(&["diff", "--cached", "--name-status"]).trim(),
        "R100\tsrc/a.txt\tLib/b.txt"
    );
    assert!(repo.0.join("other.txt").exists());
    // Its history is there before the rename is committed.
    let found = log::file_log(&path("Lib/b.txt"), 10).unwrap();
    assert_eq!(found[0].subject, "first");
}

#[test]
fn reports_an_ignored_folder_as_one_entry() {
    let repo = Repo::new();
    repo.write(".gitignore", "node_modules/\n.env\n");
    repo.write("node_modules/a/index.js", "");
    repo.write(".env", "");
    let found = tauri::async_runtime::block_on(super::git_status(repo.root().into()));
    let mut ignored: Vec<_> = found
        .iter()
        .filter(|(_, status)| **status == "ignored")
        .map(|(path, _)| path.strip_prefix(repo.root()).unwrap())
        .collect();
    ignored.sort();
    assert_eq!(ignored, ["/.env", "/node_modules"]);
}

#[test]
fn names_what_is_ignored_in_a_folder() {
    let repo = Repo::new();
    repo.write(".gitignore", "generated/\nmixed/\n*.gen.ts\n");
    for path in ["src/a.ts", "src/b.gen.ts", "src/generated/c.ts", "mixed/tracked.ts"] {
        repo.write(path, "");
    }
    repo.git(&["add", "-f", "mixed/tracked.ts"]);
    let ignored = |folder: &str| {
        let folder = repo.0.join(folder);
        let mut found = tauri::async_runtime::block_on(super::git_ignored_in(folder.to_str().unwrap().into()));
        found.sort();
        found
    };
    assert_eq!(ignored("src"), ["b.gen.ts", "generated"]);
    // A folder with a tracked file is not ignored, and neither is what is in a folder someone named on purpose.
    assert!(ignored("").is_empty());
    assert!(ignored("src/generated").is_empty());
    assert!(ignored("missing").is_empty());
}

#[test]
fn updates_only_branches_that_are_behind() {
    let repo = Repo::new();
    repo.write("a.txt", "1");
    repo.commit_all("one");
    repo.git(&["config", "remote.o.url", "."]);
    repo.git(&["config", "remote.o.fetch", "+refs/heads/*:refs/remotes/o/*"]);
    for name in ["behind", "ahead"] {
        repo.git(&["branch", name]);
        repo.git(&["update-ref", &format!("refs/remotes/o/{name}"), "HEAD"]);
        repo.git(&["branch", "--set-upstream-to", &format!("o/{name}"), name]);
    }
    repo.write("a.txt", "2");
    repo.commit_all("two");
    // `behind` lags its upstream; `ahead` has a commit its upstream lacks.
    repo.git(&["update-ref", "refs/remotes/o/behind", "HEAD"]);
    repo.git(&["checkout", "-q", "ahead"]);
    repo.write("b.txt", "x");
    repo.commit_all("local");
    repo.git(&["checkout", "-q", "main"]);

    assert_eq!(branches::update(repo.root(), None).unwrap(), vec!["behind"]);
    assert_eq!(repo.git(&["rev-parse", "behind"]), repo.git(&["rev-parse", "main"]));
    assert!(branches::update(repo.root(), None).unwrap().is_empty());
}

#[cfg(unix)]
#[test]
fn what_runs_by_itself_starts_no_programs_of_the_project() {
    use std::os::unix::fs::PermissionsExt;
    let (repo, remote) = (Repo::new(), Repo::new());
    remote.write("a.txt", "a");
    remote.commit_all("first");
    repo.git(&["remote", "add", "origin", remote.root()]);
    let marks = |name: &str, script: &str| {
        repo.write(name, &format!("#!/bin/sh\ntouch \"{}/ran-{script}\"\n", repo.root()));
        fs::set_permissions(repo.0.join(name), fs::Permissions::from_mode(0o755)).unwrap();
    };
    marks(".git/hooks/reference-transaction", "hook");
    marks(".git/watch", "watch");
    repo.git(&["config", "core.fsmonitor", ".git/watch"]);
    let ran = || ["hook", "watch"].map(|name| repo.0.join(format!("ran-{name}")).exists());

    let fetch = |background| tauri::async_runtime::block_on(sync::git_fetch(repo.root().into(), background)).unwrap();
    fetch(true);
    repo.status();
    assert_eq!(ran(), [false, false]);
    // Asked for, hooks run as in a terminal.
    remote.write("a.txt", "a2");
    remote.commit_all("second");
    fetch(false);
    assert_eq!(ran(), [true, false]);
}

#[test]
fn the_automatic_fetch_skips_a_folder_without_a_repository() {
    let repo = Repo::new();
    let fetch = |background| tauri::async_runtime::block_on(sync::git_fetch(repo.root().into(), background));
    // A repository that git cannot read is still reported.
    fs::remove_file(repo.0.join(".git/HEAD")).unwrap();
    assert!(fetch(true).is_err());
    fs::remove_dir_all(repo.0.join(".git")).unwrap();
    assert_eq!(fetch(true), Ok(()));
    // Asked for, git says what is wrong.
    assert!(fetch(false).unwrap_err().contains("not a git repository"));
}

#[test]
fn the_branch_menu_knows_what_can_be_pushed() {
    let found = |repo: &Repo| {
        let it = super::syncing(repo.root());
        (it.remotes, it.ahead, it.follows)
    };
    let remote = Repo::new();
    remote.git(&["config", "receive.denyCurrentBranch", "ignore"]);
    let repo = Repo::new();
    repo.write("a", "1");
    repo.commit_all("one");
    assert_eq!(found(&repo), (false, None, false));
    repo.git(&["remote", "add", "origin", remote.root()]);
    // All of a new branch is pushed.
    assert_eq!(found(&repo), (true, Some(1), false));
    repo.git(&["push", "-q", "-u", "origin", "main"]);
    assert_eq!(found(&repo), (true, Some(0), true));
    repo.write("a", "2");
    repo.commit_all("two");
    assert_eq!(found(&repo), (true, Some(1), true));

    // A push goes to the branch of the same name, whatever this one follows.
    repo.git(&["checkout", "-q", "-b", "other", "--track", "origin/main"]);
    repo.git(&["push", "-q", "origin", "main"]);
    repo.write("a", "3");
    repo.commit_all("three");
    assert_eq!(found(&repo), (true, Some(1), true));
    assert_eq!(super::sync::push_plan(repo.root()).unwrap().commits.len(), 1);
    repo.git(&["push", "-q", "origin", "other"]);
    assert_eq!(found(&repo), (true, Some(0), true));

    // It can pull what was never fetched here.
    repo.git(&["update-ref", "-d", "refs/remotes/origin/main"]);
    assert_eq!(found(&repo), (true, Some(0), true));
    repo.git(&["checkout", "-q", "--detach"]);
    assert_eq!(found(&repo), (true, None, false));
}
