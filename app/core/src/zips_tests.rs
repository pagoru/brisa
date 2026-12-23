use super::*;
use zip::write::SimpleFileOptions;

struct Temp(PathBuf);
impl Temp {
    fn new(name: &str) -> Temp {
        let dir = std::env::temp_dir().join(format!("brisa-zips-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Temp(dir)
    }
    /// A zip that is open: a stored `mimetype`, `src/a.txt`, `src/b.txt` without an entry for `src`, and an empty `out/`.
    fn zip(&self) -> String {
        let path = self.0.join("kit.zip");
        let mut out = zip::ZipWriter::new(File::create(&path).unwrap());
        out.set_raw_comment(b"kept"[..].into()).unwrap();
        let stored = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        let packed = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for (name, text, options) in [("mimetype", "app/kit", stored), ("src/b.txt", "bee", packed), ("src/a.txt", "one", packed)] {
            out.start_file(name, options).unwrap();
            out.write_all(text.as_bytes()).unwrap();
        }
        out.add_directory("out/", stored).unwrap();
        out.finish().unwrap();
        let path = path.to_str().unwrap().to_string();
        open(&path, None).unwrap();
        path
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        lock(&OPEN).retain(|path, _| !path.starts_with(&self.0));
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn paths(zip: &str) -> Vec<String> {
    lock(&opened(zip).unwrap()).files.keys().cloned().collect()
}
fn text(zip: &str, key: &str) -> String {
    String::from_utf8(read(&Path::new(zip).join(key), 1000).unwrap().unwrap()).unwrap()
}
fn put(zip: &str, key: &str, text: &str) {
    super::write(&Path::new(zip).join(key), text.into()).unwrap().unwrap();
}
/// The entries on disk, in order.
fn on_disk(path: &str) -> Vec<(String, String)> {
    let mut zip = zip::ZipArchive::new(File::open(path).unwrap()).unwrap();
    let mut out = vec![];
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).unwrap();
        let mut text = String::new();
        entry.read_to_string(&mut text).unwrap();
        out.push((entry.name().unwrap().into_owned(), text));
    }
    out
}
fn on_disk_names(path: &str) -> Vec<String> {
    on_disk(path).into_iter().map(|(name, _)| name).collect()
}
fn moves(zip: &str, pairs: &[(&str, &str)]) -> Vec<(PathBuf, PathBuf)> {
    pairs.iter().map(|(a, b)| (Path::new(zip).join(a), Path::new(zip).join(b))).collect()
}

#[test]
fn keeps_changes_in_memory_until_saved() {
    let temp = Temp::new("memory");
    let zip = temp.zip();
    assert_eq!(paths(&zip), ["mimetype", "out", "src", "src/a.txt", "src/b.txt"]);
    let before = fs::read(&zip).unwrap();
    put(&zip, "src/a.txt", "two");
    create(&Path::new(&zip).join("src/new.txt"), false).unwrap().unwrap();
    assert_eq!(text(&zip, "src/a.txt"), "two");
    assert_eq!(state(&zip).unwrap().changes, 2);
    assert_eq!(fs::read(&zip).unwrap(), before);

    save(&zip, None).unwrap();
    assert_eq!(state(&zip).unwrap().changes, 0);
    // Entries keep their place; new ones come last.
    assert_eq!(on_disk_names(&zip), ["mimetype", "src/b.txt", "src/a.txt", "out/", "src/new.txt"]);
    assert_eq!(on_disk(&zip)[2].1, "two");
    let mut saved = zip::ZipArchive::new(File::open(&zip).unwrap()).unwrap();
    assert_eq!(saved.comment(), b"kept");
    assert_eq!(saved.by_index(0).unwrap().compression(), zip::CompressionMethod::Stored);
    assert_eq!(fs::read_dir(&temp.0).unwrap().count(), 1);
}

#[test]
fn steps_back_and_forward_also_after_a_save() {
    let temp = Temp::new("steps");
    let zip = temp.zip();
    put(&zip, "src/a.txt", "two");
    relocate(Path::new(&zip), "Rename", &moves(&zip, &[("src", "lib")]), &[]).unwrap().unwrap();
    remove(&Path::new(&zip).join("lib/b.txt")).unwrap().unwrap();
    assert_eq!(paths(&zip), ["lib", "lib/a.txt", "mimetype", "out"]);
    save(&zip, None).unwrap();
    assert_eq!(on_disk_names(&zip), ["mimetype", "out/", "lib/a.txt"]);

    let step = go(&zip, true).unwrap().unwrap();
    assert_eq!(step.label, "Delete b.txt");
    assert!(step.path.unwrap().ends_with("lib/b.txt"));
    // From the zip as it was opened, which the save has replaced.
    assert_eq!(text(&zip, "lib/b.txt"), "bee");
    let step = go(&zip, true).unwrap().unwrap();
    assert!(step.renames[0].0.ends_with("lib") && step.renames[0].1.ends_with("src"));
    go(&zip, true).unwrap().unwrap();
    assert!(go(&zip, true).unwrap().is_none());
    assert_eq!(text(&zip, "src/a.txt"), "one");
    save(&zip, None).unwrap();
    assert_eq!(on_disk_names(&zip), ["mimetype", "src/b.txt", "src/a.txt", "out/"]);

    go(&zip, false).unwrap().unwrap();
    assert_eq!(state(&zip).unwrap().redo.unwrap(), "Rename src");
    // A new change forgets what was undone.
    put(&zip, "src/a.txt", "three");
    assert!(state(&zip).unwrap().redo.is_none());
}

#[test]
fn counts_changes_as_a_person_would() {
    let temp = Temp::new("count");
    let zip = temp.zip();
    put(&zip, "src/a.txt", "one");
    assert!(state(&zip).unwrap().undo.is_none(), "the same text is no change");
    put(&zip, "src/a.txt", "two");
    put(&zip, "src/a.txt", "one");
    assert_eq!(state(&zip).unwrap().changes, 0, "typed back");
    relocate(Path::new(&zip), "Rename", &moves(&zip, &[("src/a.txt", "src/c.txt")]), &[]).unwrap().unwrap();
    assert_eq!(state(&zip).unwrap().changes, 1);
    create(&Path::new(&zip).join("empty"), true).unwrap().unwrap();
    assert_eq!(state(&zip).unwrap().changes, 1);
    save(&zip, None).unwrap();
    assert!(on_disk_names(&zip).contains(&"empty/".to_string()));
}

#[test]
fn a_copy_leaves_the_zip_and_its_changes() {
    let temp = Temp::new("copy");
    let zip = temp.zip();
    put(&zip, "src/a.txt", "two");
    let copy = temp.0.join("copy.zip").to_str().unwrap().to_string();
    save(&zip, Some(copy.clone())).unwrap();
    assert_eq!(on_disk(&copy)[2].1, "two");
    assert_eq!(on_disk(&zip)[2].1, "one");
    assert_eq!(state(&zip).unwrap().changes, 1);
}

#[test]
fn a_zip_changed_by_another_program() {
    let temp = Temp::new("other");
    let zip = temp.zip();
    let replace = |text: &str| {
        let next = temp.0.join("next");
        let mut out = zip::ZipWriter::new(File::create(&next).unwrap());
        out.start_file("only.txt", SimpleFileOptions::default()).unwrap();
        out.write_all(text.as_bytes()).unwrap();
        out.finish().unwrap();
        fs::rename(next, &zip).unwrap();
    };
    // Nothing to lose: the new one is shown.
    replace("new");
    state(&zip).unwrap();
    assert_eq!(paths(&zip), ["only.txt"]);
    // Something to lose: it stays, and is never written over the other program's.
    put(&zip, "only.txt", "mine");
    replace("longer than before");
    state(&zip).unwrap();
    assert_eq!(text(&zip, "only.txt"), "mine");
    assert!(save(&zip, None).unwrap_err().contains("changed on disk"));
    assert_eq!(on_disk(&zip)[0].1, "longer than before");
    // Written into the open file itself: what is read from it cannot be relied on.
    go(&zip, true).unwrap();
    state(&zip).unwrap();
    fs::write(&zip, "overwritten in place, with something that is no zip").unwrap();
    assert!(read(&Path::new(&zip).join("only.txt"), 100).unwrap().unwrap_err().contains("overwritten"));
}

#[test]
fn copies_between_the_disk_and_a_zip() {
    let temp = Temp::new("disk");
    let zip = temp.zip();
    let folder = temp.0.join("folder");
    fs::create_dir_all(folder.join("deep")).unwrap();
    fs::write(folder.join("deep/x.txt"), "ex").unwrap();
    copy_in(Path::new(&zip), "Add", &[(folder.clone(), Path::new(&zip).join("src/folder"))]).unwrap().unwrap();
    assert_eq!(text(&zip, "src/folder/deep/x.txt"), "ex");
    assert_eq!(state(&zip).unwrap().undo.unwrap(), "Add folder");
    copy_out(&Path::new(&zip).join("src"), &temp.0.join("src")).unwrap().unwrap();
    assert_eq!(fs::read_to_string(temp.0.join("src/folder/deep/x.txt")).unwrap(), "ex");
    assert_eq!(fs::read_to_string(temp.0.join("src/a.txt")).unwrap(), "one");
    // The zip itself is a file like any other.
    assert!(kind(Path::new(&zip)).is_none() && copy_out(Path::new(&zip), &temp.0.join("z")).is_none());
}

#[test]
fn unsaved_changes_come_back_after_quitting() {
    let temp = Temp::new("draft");
    let zip = temp.zip();
    put(&zip, "src/a.txt", "two");
    remove(&Path::new(&zip).join("mimetype")).unwrap().unwrap();
    let draft = temp.0.join("draft.zip");
    lock(&opened(&zip).unwrap()).write(&draft).unwrap();
    lock(&OPEN).remove(Path::new(&zip));

    open(&zip, Some(draft.clone())).unwrap();
    assert!(draft.exists());
    let now = state(&zip).unwrap();
    assert_eq!((now.changes, now.undo.as_deref()), (2, Some("Restore unsaved changes")));
    assert_eq!(text(&zip, "src/a.txt"), "two");
    go(&zip, true).unwrap();
    assert_eq!(state(&zip).unwrap().changes, 0);
    lock(&opened(&zip).unwrap()).keep().unwrap();
    assert!(!draft.exists());
}

#[test]
fn a_copy_of_unsaved_changes_outlives_a_crash() {
    let temp = Temp::new("crash");
    let zip = temp.zip();
    let draft = temp.0.join("drafts/draft.zip");
    let keep = || lock(&opened(&zip).unwrap()).keep().unwrap();
    // Gone without a word, twice: the copy that was read back is still there the second time.
    let crash = || {
        lock(&OPEN).remove(Path::new(&zip));
        open(&zip, Some(draft.clone())).unwrap();
    };
    crash();
    put(&zip, "src/a.txt", "two");
    keep();
    crash();
    crash();
    assert_eq!(text(&zip, "src/a.txt"), "two");

    // Another Brisa that opens the zip meanwhile leaves the copy alone.
    let mut other = load(Path::new(&zip)).unwrap();
    other.draft = Some(draft.clone());
    assert!(!other.owns_draft());
    other.keep().unwrap();
    assert!(draft.exists());

    save(&zip, None).unwrap();
    assert!(!draft.exists());
    crash();
    assert_eq!(state(&zip).unwrap().changes, 0);
}

#[test]
fn an_open_zip_with_changes_stays_where_it_is() {
    let temp = Temp::new("held");
    let zip = temp.zip();
    assert!(check_saved(&temp.0).is_ok());
    put(&zip, "src/a.txt", "two");
    assert!(check_saved(&temp.0).unwrap_err().contains("unsaved"));
    assert!(check_saved(Path::new(&zip)).is_err());
}

#[test]
fn commands_on_files_work_in_a_zip() {
    use crate::files::{create_path, duplicate_path, list_files, plan_move, read_dir, read_file, rename_path, trash_path};
    let temp = Temp::new("commands");
    let zip = temp.zip();
    let at = |key: &str| format!("{zip}/{key}");
    tauri::async_runtime::block_on(async {
        assert_eq!(read_dir(zip.clone()).await.unwrap().len(), 3);
        assert_eq!(read_file(at("src/a.txt")).await.unwrap(), "one");
        assert_eq!(create_path(zip.clone(), at("src"), "c.txt".into(), false).await.unwrap(), at("src/c.txt"));
        assert!(create_path(zip.clone(), at("src"), "c.txt".into(), false).await.is_err());
        assert_eq!(duplicate_path(zip.clone(), at("src/a.txt")).await.unwrap(), at("src/a copy.txt"));
        assert_eq!(rename_path(zip.clone(), at("src/c.txt"), "d.txt".into()).await.unwrap(), at("src/d.txt"));
        assert!(rename_path(zip.clone(), at("src/d.txt"), "a.txt".into()).await.is_err());
        trash_path(zip.clone(), at("src/b.txt")).await.unwrap();
        assert_eq!(list_files(zip.clone()).await, ["mimetype", "src/a copy.txt", "src/a.txt", "src/d.txt"]);
        assert!(plan_move(zip.clone(), vec![at("src")], at("out")).await.is_ok());
        assert!(plan_move(zip.clone(), vec![at("src")], at("src")).await.is_err());
    });
    assert_eq!(state(&zip).unwrap().undo.unwrap(), "Delete b.txt");
}

#[test]
fn a_file_that_is_no_zip_says_so() {
    let temp = Temp::new("broken");
    let path = temp.0.join("a.zip");
    fs::write(&path, "just some text").unwrap();
    assert!(open(path.to_str().unwrap(), None).is_err());
}
