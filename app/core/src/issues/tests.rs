//! The issues branch against real repositories: clones of one bare remote in the temporary folder.

use super::{branch::*, text};
use crate::git::run::change;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU32, Ordering},
};

const ISSUE: &str = "---\nid: \"\"\ntype: bug\nstatus: open\npriority: p1\nsummary: \"Tabs: lost | gone\"\nassignee: \"\"\nresolution: \"\"\n---\n\n## Description\n\nText.\n";

struct Place(PathBuf);

impl Place {
    fn new() -> Place {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!("brisa issue's {}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        run(&dir, &["init", "-q", "--bare", "remote.git"]);
        Place(dir)
    }
    /// A clone with a commit on `main`, checked out.
    fn clone(&self, name: &str) -> String {
        run(&self.0, &["clone", "-q", "remote.git", name]);
        let root = self.0.join(name);
        run(&root, &["config", "user.name", name]);
        run(&root, &["config", "user.email", "test@example.com"]);
        run(&root, &["checkout", "-q", "-B", "main"]);
        fs::write(root.join("code.txt"), "code").unwrap();
        run(&root, &["add", "-A"]);
        run(&root, &["commit", "-q", "-m", "code"]);
        root.to_str().unwrap().into()
    }
    fn base(&self) -> PathBuf {
        self.0.join("waiting")
    }
    fn away(&self, away: bool) {
        let (here, there) = (self.0.join("remote.git"), self.0.join("gone.git"));
        if away { fs::rename(here, there) } else { fs::rename(there, here) }.unwrap();
    }
}

impl Drop for Place {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn run(dir: &Path, args: &[&str]) -> String {
    change(dir.to_str().unwrap(), args, None).unwrap()
}

fn show(root: &str, path: &str) -> String {
    run(Path::new(root), &["show", &format!("origin/issues:{path}")])
}

fn paths(found: &Issues) -> Vec<String> {
    found.files.as_ref().unwrap().iter().map(|f| f.path.clone()).collect()
}

#[test]
fn starts_the_branch_and_touches_nothing_else() {
    let place = Place::new();
    let (a, b) = (place.clone("a"), place.clone("b"));
    fs::write(Path::new(&a).join("code.txt"), "not committed").unwrap();
    run(Path::new(&a), &["add", "-A"]);
    assert_eq!(read_now(&place.base(), &a, true, "").unwrap().state, "none");
    init_now(&a).unwrap();
    init_now(&b).unwrap();
    let made = create_now(&place.base(), &a, ISSUE).unwrap();
    assert_eq!(made.path.as_deref(), Some("open/0001-tabs-lost-gone.md"));
    assert_eq!(made.taken, None);

    let found = read_now(&place.base(), &b, true, "").unwrap();
    assert_eq!((found.state, paths(&found)), ("ready", vec!["open/0001-tabs-lost-gone.md".into()]));
    assert!(found.template.contains("## Description"));
    assert!(read_now(&place.base(), &b, false, &found.commit).unwrap().files.is_none());
    assert!(show(&a, "INDEX.md").ends_with("| 0001 | bug | open | p1 | Tabs: lost \\| gone |\n"));

    assert_eq!(run(Path::new(&a), &["status", "--porcelain"]), "M  code.txt\n");
    assert_eq!(run(Path::new(&a), &["branch", "--format=%(refname:short)"]), "main\n");
    // No history in common with the code.
    assert_eq!(run(Path::new(&a), &["log", "--format=%s", "origin/issues"]).lines().count(), 2);
}

#[test]
fn clones_that_file_at_once_get_different_numbers() {
    let place = Place::new();
    let roots: Vec<String> = ["a", "b", "c"].map(|name| place.clone(name)).into();
    init_now(&roots[0]).unwrap();
    // Processes, as in life: within one the changes take turns.
    let exe = std::env::current_exe().unwrap();
    let all: Vec<_> = roots
        .iter()
        .map(|root| {
            std::process::Command::new(&exe)
                .args(["issues::tests::files_three", "--exact", "--ignored"])
                .env("BRISA_TEST_ROOT", root)
                .env("BRISA_TEST_BASE", place.base())
                .stdout(std::process::Stdio::null())
                .spawn()
                .unwrap()
        })
        .collect();
    for mut child in all {
        assert!(child.wait().unwrap().success());
    }
    let found = read_now(&place.base(), &roots[0], true, "").unwrap();
    let mut numbers: Vec<u32> = paths(&found).iter().filter_map(|p| text::number(p)).collect();
    numbers.sort();
    assert_eq!(numbers, (1..=9).collect::<Vec<_>>());
    assert_eq!(text::last_number(&show(&roots[0], "INDEX.md")), 9);
}

#[test]
#[ignore = "one of the processes of the test above"]
fn files_three() {
    let root = std::env::var("BRISA_TEST_ROOT").unwrap();
    let base = PathBuf::from(std::env::var("BRISA_TEST_BASE").unwrap());
    read_now(&base, &root, true, "").unwrap();
    for _ in 0..3 {
        // Refused when the others are first too many times in a row; the user would press again.
        while let Err(e) = create_now(&base, &root, ISSUE) {
            assert!(e.contains("Try again"), "{e}");
        }
    }
}

#[test]
fn says_which_number_was_taken() {
    let place = Place::new();
    let (a, b) = (place.clone("a"), place.clone("b"));
    init_now(&a).unwrap();
    read_now(&place.base(), &b, true, "").unwrap();
    create_now(&place.base(), &a, ISSUE).unwrap();
    let made = create_now(&place.base(), &b, ISSUE).unwrap();
    assert_eq!((made.path.as_deref(), made.taken.as_deref()), (Some("open/0002-tabs-lost-gone.md"), Some("0001")));
}

#[test]
fn a_status_moves_the_file_and_its_row_and_a_stale_edit_is_refused() {
    let place = Place::new();
    let (a, b) = (place.clone("a"), place.clone("b"));
    init_now(&a).unwrap();
    let path = create_now(&place.base(), &a, ISSUE).unwrap().path.unwrap();
    let text = show(&a, &path);
    read_now(&place.base(), &b, true, "").unwrap();

    let started = update_now(&place.base(), &a, &path, &text, &text::set_field(&text, "status", "in-progress")).unwrap();
    assert_eq!(started, path);
    let now = show(&a, &path);
    assert_eq!(text::field(&now, "assignee"), "a");
    let error = update_now(&place.base(), &b, &path, &text, &text::set_field(&text, "priority", "p0")).unwrap_err();
    assert!(error.contains("Someone else changed"), "{error}");

    let done = text::set_field(&text::set_field(&now, "status", "done"), "resolution", "PR #1");
    let closed = update_now(&place.base(), &b, &path, &now, &done).unwrap();
    assert_eq!(closed, "closed/0001-tabs-lost-gone.md");
    let found = read_now(&place.base(), &a, true, "").unwrap();
    assert_eq!(paths(&found), [closed.clone()]);
    let index = show(&a, "INDEX.md");
    assert_eq!(index.matches("| 0001 |").count(), 1);
    assert!(index.contains("| 0001 | bug | done |"));
    let back = update_now(&place.base(), &a, &closed, &done, &text::set_field(&done, "status", "open")).unwrap();
    assert_eq!(back, path);
    assert_eq!(text::field(&show(&a, &path), "assignee"), "");
    assert!(update_now(&place.base(), &a, "../x.md", "", "").is_err());
}

#[test]
fn waits_while_the_remote_is_away_and_is_sent_once() {
    let place = Place::new();
    let (a, b) = (place.clone("a"), place.clone("b"));
    init_now(&a).unwrap();
    place.away(true);
    let made = create_now(&place.base(), &a, ISSUE).unwrap();
    assert_eq!(made.path, None);
    let found = read_now(&place.base(), &a, true, "").unwrap();
    assert!(!found.offline.is_empty() && found.read.is_some());
    assert_eq!(found.waiting.len(), 1);
    assert!(send_now(&place.base(), &a).is_err());
    assert!(discard_now(&place.base(), &a, "../../x").is_err());

    place.away(false);
    create_now(&place.base(), &b, "---\nid: \"\"\nstatus: open\nsummary: Another\n---\n").unwrap_err();
    read_now(&place.base(), &b, true, "").unwrap();
    create_now(&place.base(), &b, "---\nid: \"\"\nstatus: open\nsummary: Another\n---\n").unwrap();
    let kept = fs::read_dir(place.base()).unwrap().next().unwrap().unwrap().path().join(format!("{}.md", made.key));
    let copy = fs::read(&kept).unwrap();
    let found = read_now(&place.base(), &a, true, "").unwrap();
    assert!(found.offline.is_empty() && found.waiting.is_empty());
    assert_eq!(found.sent[&made.key], "open/0002-tabs-lost-gone.md");
    // Brisa was closed after the push and before it forgot the copy.
    fs::write(&kept, copy).unwrap();
    let found = read_now(&place.base(), &a, true, "").unwrap();
    assert_eq!((found.waiting.len(), paths(&found).len()), (0, 2));
}

#[test]
fn works_without_a_remote_and_leaves_a_checked_out_branch_alone() {
    let place = Place::new();
    let a = place.clone("a");
    run(Path::new(&a), &["remote", "remove", "origin"]);
    init_now(&a).unwrap();
    create_now(&place.base(), &a, ISSUE).unwrap();
    let found = read_now(&place.base(), &a, true, "").unwrap();
    assert_eq!((found.remote.as_str(), paths(&found).len()), ("", 1));
    run(Path::new(&a), &["worktree", "add", "-q", "../w", "issues"]);
    assert!(create_now(&place.base(), &a, ISSUE).unwrap_err().contains("checked out"));
    assert_eq!(read_now(&place.base(), place.0.to_str().unwrap(), true, "").unwrap().state, "norepo");
}

#[test]
fn keeps_the_rest_of_an_index_and_tells_rows_with_one_number_apart() {
    let old = "# Index\n\nNext id: 0003\n\n| Id | Status | Summary |\n| --- | --- | --- |\n| 0002 | open | One |\n| 0002 | open | Two |\n\nEnd.\n";
    let issue = |status: &str, summary: &str| format!("---\nid: \"0002\"\nstatus: {status}  # open | done\nsummary: {summary}\n---\n");
    let changed = text::index(old, &issue("done", "Two!"), Some(&issue("open", "Two")));
    assert_eq!(changed, old.replace("| open | Two |", "| done | Two! |"));
    let added = text::index(old, &issue("open", "Three").replace("0002", "0007"), None);
    assert_eq!(added, old.replace("Next id: 0003", "Next id: 0008").replace("Two |\n", "Two |\n| 0007 | open | Three |\n"));
    assert_eq!(text::index("no table\n", &issue("open", "x"), None), "no table\n");
    assert_eq!(text::slug("¿Qué?"), "qu");
    assert_eq!(text::slug("日本"), "issue");
}

#[test]
fn images_go_along_with_the_issue_that_links_them() {
    let place = Place::new();
    let (a, b) = (place.clone("a"), place.clone("b"));
    init_now(&a).unwrap();
    let bytes = [0x89, b'P', b'N', b'G', 0, 255, b'\r', b'\n'];
    let first = image_add_now(&place.base(), &a, "Screen Shot.PNG", &bytes).unwrap();
    assert!(first.ends_with("-screen-shot.png"), "{first}");
    assert_eq!(image_now(&place.base(), &a, &first).unwrap(), bytes);
    let unused = image_add_now(&place.base(), &a, "other.gif", b"GIF").unwrap();

    // Offline: it waits, and the image is sent with it.
    place.away(true);
    let linked = format!("{ISSUE}\n![a](../images/{first})\n");
    create_now(&place.base(), &a, &linked).unwrap();
    place.away(false);
    send_now(&place.base(), &a).unwrap();
    read_now(&place.base(), &b, true, "").unwrap();
    assert_eq!(image_now(&place.base(), &b, &first).unwrap(), bytes);
    assert!(image_now(&place.base(), &b, &unused).is_err());

    // Added by an edit.
    let path = "open/0001-tabs-lost-gone.md";
    let before = show(&a, path);
    let second = image_add_now(&place.base(), &a, "two.webp", b"RIFF").unwrap();
    update_now(&place.base(), &a, path, &before, &format!("{before}\n![b](../images/{second})\n")).unwrap();
    assert_eq!(show(&a, &format!("images/{second}")), "RIFF");

    assert!(image_add_now(&place.base(), &a, "a.svg", b"<svg/>").is_err());
    assert!(image_now(&place.base(), &a, "../README.md").is_err());
}
