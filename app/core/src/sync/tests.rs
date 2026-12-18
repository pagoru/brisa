//! Two computers and one repository, all in a temporary folder.
use super::*;
use std::process::Command;

struct World {
    root: PathBuf,
    address: String,
}

impl World {
    fn new(name: &str) -> Self {
        let root = std::env::temp_dir().join(format!("brisa-sync-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let remote = root.join("remote.git");
        fs::create_dir_all(&remote).unwrap();
        let init = Command::new("git")
            .args(["init", "--bare", "--quiet", "-b", "main"])
            .arg(&remote)
            .status()
            .unwrap();
        assert!(init.success());
        let address = remote.to_string_lossy().into_owned();
        World { root, address }
    }

    fn computer(&self, name: &str, settings: Option<&str>) -> Repo {
        let config = self.root.join(name);
        fs::create_dir_all(&config).unwrap();
        if let Some(settings) = settings {
            fs::write(config.join(FILE), settings).unwrap();
        }
        Repo::new(config)
    }
}

impl Drop for World {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

#[test]
fn shares_settings_between_two_computers() {
    let world = World::new("share");
    let one = world.computer("one", Some("{\"a\": 1}"));
    let found = one.fetch(&world.address).unwrap();
    assert!(found.first && found.head.is_none());
    assert!(one.apply(Some("{\"a\": 1}"), "{\"a\": 1}", None).unwrap());

    let two = world.computer("two", Some("{\"b\": 2}"));
    let found = two.fetch(&world.address).unwrap();
    assert!(found.first);
    assert_eq!(found.theirs.as_deref(), Some("{\"a\": 1}"));
    let merged = "{\"a\": 1, \"b\": 2}";
    assert!(
        two.apply(Some("{\"b\": 2}"), merged, found.head.as_deref())
            .unwrap()
    );
    assert_eq!(two.local().unwrap().as_deref(), Some(merged));
    let backup = two.config.join("settings.json.before-sync");
    assert_eq!(fs::read_to_string(backup).unwrap(), "{\"b\": 2}");

    let found = one.fetch(&world.address).unwrap();
    assert!(!found.first);
    assert_eq!(found.base.as_deref(), Some("{\"a\": 1}"));
    assert_eq!(found.theirs.as_deref(), Some(merged));
    assert!(found.our_changes.is_empty());
    assert!(
        one.apply(Some("{\"a\": 1}"), merged, found.head.as_deref())
            .unwrap()
    );
    assert_eq!(one.local().unwrap().as_deref(), Some(merged));
}

#[test]
fn reports_both_sides_and_asks_to_retry() {
    let world = World::new("retry");
    let one = world.computer("one", Some("1"));
    one.fetch(&world.address).unwrap();
    one.apply(Some("1"), "1", None).unwrap();
    let two = world.computer("two", Some("1"));
    let found = two.fetch(&world.address).unwrap();
    two.apply(Some("1"), "1", found.head.as_deref()).unwrap();

    write(&one.config, FILE, "one").unwrap();
    write(&two.config, FILE, "two").unwrap();
    let stale = one.fetch(&world.address).unwrap();
    let found = two.fetch(&world.address).unwrap();
    assert!(
        two.apply(Some("two"), "two", found.head.as_deref())
            .unwrap()
    );

    // The repository moved after `one` fetched.
    assert!(
        !one.apply(Some("one"), "one", stale.head.as_deref())
            .unwrap()
    );
    let found = one.fetch(&world.address).unwrap();
    assert_eq!(found.base.as_deref(), Some("1"));
    assert_eq!(found.theirs.as_deref(), Some("two"));
    assert_eq!(found.our_changes.len(), 1);
    assert_eq!(found.their_changes.len(), 1);
    assert_eq!(found.their_changes[0].after.as_deref(), Some("two"));

    // The file changed here while merging.
    assert!(!one.apply(Some("old"), "x", found.head.as_deref()).unwrap());
}

#[test]
fn never_commits_secrets() {
    let world = World::new("secret");
    let text = "{\"x\": \"ghp_abcdefghijklmnopqrstuvwxyz0123\"}";
    let one = world.computer("one", Some(text));
    one.fetch(&world.address).unwrap();
    assert!(one.apply(Some(text), text, None).is_err());
    assert!(check_secrets(FILE, "{\"font\": \"task-runner-with-a-long-name\"}").is_ok());
}

#[test]
fn checks_addresses() {
    for good in [
        "https://github.com/a/b.git",
        "git@github.com:a/b.git",
        "ssh://git@host/b",
    ] {
        assert!(check_address(good).is_ok(), "{good}");
    }
    for bad in [
        "-oProxyCommand=x",
        "ext::sh -c x",
        "https://token@github.com/a/b",
        "ssh://a:b@host/c",
        "http://host/b",
        "b",
    ] {
        assert!(check_address(bad).is_err(), "{bad}");
    }
}

#[test]
fn shares_the_project_list_beside_settings() {
    let world = World::new("projects");
    let one = world.computer("one", Some("{\"a\": 1}"));
    let found = one.fetch(&world.address).unwrap();
    assert!(
        one.apply(Some("{\"a\": 1}"), "{\"a\": 1}", found.head.as_deref())
            .unwrap()
    );

    // The same computer, now for the project list.
    let list = Repo::with_file(one.config.clone(), PROJECTS);
    let found = list.fetch(&world.address).unwrap();
    assert!(found.theirs.is_none());
    let text = "{\"github.com/a/b\": {\"name\": \"b\"}}";
    assert!(list.apply(None, text, found.head.as_deref()).unwrap());

    // Another computer gets both files; neither overwrites the other.
    let two = world.computer("two", None);
    let found = two.fetch(&world.address).unwrap();
    assert_eq!(found.theirs.as_deref(), Some("{\"a\": 1}"));
    let list = Repo::with_file(two.config.clone(), PROJECTS);
    let found = list.fetch(&world.address).unwrap();
    assert_eq!(found.theirs.as_deref(), Some(text));
}

#[test]
fn shares_color_schemes_as_one_file() {
    let world = World::new("schemes");
    let one = Repo::with_file(world.computer("one", None).config, SCHEMES);
    // Nobody has any: nothing to commit.
    assert!(one.fetch(&world.address).unwrap().local.is_none());
    let folder = one.config.join(crate::schemes::FOLDER);
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("a.json"), "{ // mine\n}").unwrap();
    fs::write(folder.join("notes.txt"), "not a scheme").unwrap();
    let found = one.fetch(&world.address).unwrap();
    let text = found.local.clone().unwrap();
    assert!(!text.contains("notes"));
    assert!(one.apply(Some(&text), &text, found.head.as_deref()).unwrap());

    let two = Repo::with_file(world.computer("two", None).config, SCHEMES);
    let found = two.fetch(&world.address).unwrap();
    assert_eq!(found.theirs.as_deref(), Some(text.as_str()));
    assert!(two.apply(None, &text, found.head.as_deref()).unwrap());
    let copy = two.config.join(crate::schemes::FOLDER).join("a.json");
    assert_eq!(fs::read_to_string(&copy).unwrap(), "{ // mine\n}");

    // Deleting the last one is a change too, and only one.
    fs::remove_file(&copy).unwrap();
    let found = two.fetch(&world.address).unwrap();
    assert_eq!(found.local.as_deref(), Some("{}\n"));
    assert_eq!(found.our_changes.len(), 1);
    assert!(two.apply(Some("{}\n"), "{}\n", found.head.as_deref()).unwrap());
    let found = two.fetch(&world.address).unwrap();
    assert!(found.our_changes.is_empty() && found.their_changes.is_empty());

    let found = one.fetch(&world.address).unwrap();
    assert_eq!(found.theirs.as_deref(), Some("{}\n"));
    assert!(one.apply(Some(&text), "{}\n", found.head.as_deref()).unwrap());
    assert!(!folder.join("a.json").exists() && folder.join("notes.txt").exists());
}
