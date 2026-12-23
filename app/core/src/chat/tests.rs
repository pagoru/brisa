//! Several people, each with a Brisa of their own, and one repository on this disk that stands in for GitHub.

use super::{
    Action, Failure, act,
    cache::branch,
    engine::{Engine, README, README_TEXT},
    hub::{Hub, Info, Invitation},
    state::{Keeper, Standing, Store},
    view::{ChatView, View},
    wire::Quote,
};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU32, Ordering},
    },
};

const REPO: &str = "ana/brisa-chat";
const HOUR: i64 = 3_600_000;

#[derive(Default)]
struct Accounts {
    exists: bool,
    public: bool,
    invited: Vec<(u64, String)>,
    members: BTreeSet<String>,
}

struct World {
    folder: PathBuf,
    accounts: Mutex<Accounts>,
}

impl Drop for World {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.folder);
    }
}

fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .arg("--git-dir")
        .arg(dir)
        .args(["-c", "user.name=x", "-c", "user.email=x@localhost"])
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8_lossy(&out.stdout).trim().to_owned()
}

impl World {
    fn new() -> Arc<Self> {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let folder = std::env::temp_dir().join(format!("brisa-chat-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        fs::create_dir_all(&folder).unwrap();
        Arc::new(Self { folder, accounts: Mutex::default() })
    }

    fn remote(&self) -> PathBuf {
        self.folder.join("remote.git")
    }

    fn git(&self, args: &[&str]) -> String {
        git(&self.remote(), args)
    }

    fn make(&self) {
        let dir = self.remote();
        if dir.exists() {
            return;
        }
        fs::create_dir_all(&dir).unwrap();
        self.git(&["init", "--bare", "--quiet", "--initial-branch=main"]);
        self.git(&["config", "uploadpack.allowFilter", "true"]);
        // As the activity list of GitHub: who pushed what.
        let hook = dir.join("hooks/post-receive");
        fs::create_dir_all(dir.join("hooks")).unwrap();
        fs::write(&hook, "#!/bin/sh\nwhile read old new ref; do echo \"$WHO $ref $new\" >> activity; done\necho push >> pushes\n").unwrap();
        #[cfg(unix)]
        fs::set_permissions(&hook, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
    }

    fn branches(&self) -> Vec<String> {
        self.git(&["for-each-ref", "--format=%(refname:short)"]).lines().map(str::to_owned).collect()
    }

    fn pushes(&self) -> usize {
        fs::read_to_string(self.remote().join("pushes")).map_or(0, |t| t.lines().count())
    }

    fn person(self: &Arc<Self>, login: &str) -> Person {
        self.computer(login, "one")
    }

    fn computer(self: &Arc<Self>, login: &str, name: &str) -> Person {
        let folder = self.folder.join(format!("{login}-{name}"));
        let kept = Arc::new(Kept::default());
        let store = Store::new(folder.clone(), Box::new(kept.clone()));
        let hub = FakeHub { world: self.clone(), me: login.to_owned() };
        Person { engine: Engine::new(folder, store, Box::new(hub)), login: login.to_owned(), kept }
    }
}

struct FakeHub {
    world: Arc<World>,
    me: String,
}

impl Hub for FakeHub {
    fn login(&self) -> Result<String, String> {
        Ok(self.me.clone())
    }

    fn info(&self, _: &str) -> Result<Info, String> {
        let accounts = self.world.accounts.lock().unwrap();
        Ok(Info { name: REPO.into(), private: !accounts.public, admin: self.me == "ana" })
    }

    fn create(&self) -> Result<String, String> {
        self.world.make();
        self.world.accounts.lock().unwrap().exists = true;
        Ok(REPO.into())
    }

    fn describe(&self, _: &str) -> Result<(), String> {
        Ok(())
    }

    fn invite(&self, _: &str, login: &str) -> Result<(), String> {
        let mut accounts = self.world.accounts.lock().unwrap();
        if !accounts.members.contains(login) {
            let id = accounts.invited.len() as u64 + 1;
            accounts.invited.push((id, login.to_owned()));
        }
        Ok(())
    }

    fn remove(&self, _: &str, login: &str) -> Result<(), String> {
        let mut accounts = self.world.accounts.lock().unwrap();
        accounts.invited.retain(|(_, l)| l != login);
        accounts.members.remove(login);
        Ok(())
    }

    fn invitations(&self) -> Result<Vec<Invitation>, String> {
        let accounts = self.world.accounts.lock().unwrap();
        Ok(accounts.invited.iter().filter(|(_, l)| *l == self.me).map(|(id, _)| Invitation { id: *id, repo: REPO.into(), by: "ana".into() }).collect())
    }

    fn answer(&self, id: u64, accept: bool) -> Result<(), String> {
        let mut accounts = self.world.accounts.lock().unwrap();
        accounts.invited.retain(|(i, _)| *i != id);
        if accept {
            accounts.members.insert(self.me.clone());
        }
        Ok(())
    }

    fn repos(&self) -> Result<Vec<String>, String> {
        Ok(if self.world.remote().exists() { vec![REPO.into()] } else { Vec::new() })
    }

    fn pushers(&self, _: &str, branch: &str, commit: Option<&str>) -> Result<Vec<String>, String> {
        let log = fs::read_to_string(self.world.remote().join("activity")).unwrap_or_default();
        let lines = log.lines().rev().map(|l| l.split(' ').collect::<Vec<_>>());
        Ok(lines.filter(|l| l[1] == format!("refs/heads/{branch}") && commit.is_none_or(|c| c == l[2])).map(|l| l[0].to_owned()).collect())
    }

    fn url(&self, _: &str) -> String {
        self.world.remote().to_string_lossy().into_owned()
    }

    fn auth(&self) -> Vec<String> {
        vec!["-c".into(), format!("remote.origin.receivepack=env WHO={} git-receive-pack", self.me)]
    }
}

#[derive(Default)]
struct Kept(Mutex<Option<String>>);

impl Keeper for Arc<Kept> {
    fn get(&self) -> Result<Option<String>, Failure> {
        Ok(self.0.lock().unwrap().clone())
    }

    fn set(&self, text: &str) -> Result<(), Failure> {
        *self.0.lock().unwrap() = Some(text.to_owned());
        Ok(())
    }
}

struct Person {
    engine: Engine,
    login: String,
    kept: Arc<Kept>,
}

impl Person {
    fn act(&self, action: Action) -> Option<String> {
        act(&self.engine, action).unwrap_or_else(|e| panic!("{}: {e:?}", self.login))
    }

    fn sync(&self) {
        self.engine.sync(REPO).unwrap_or_else(|e| panic!("{}: {e:?}", self.login));
    }

    fn view(&self) -> View {
        self.engine.view().unwrap()
    }

    fn chat(&self) -> ChatView {
        self.view().chats.remove(0)
    }

    /// As if there was room for a push; `the_limit_of_pushes` is about the rest.
    fn say(&self, text: &str) {
        self.write(text);
        self.calm();
        self.sync();
    }

    fn calm(&self) {
        self.engine.store.with(|s| { s.repos.values_mut().for_each(|r| r.pushes.clear()); Ok(()) }).unwrap();
    }

    fn write(&self, text: &str) {
        self.act(Action::Send { chat: self.chat().id, text: text.into(), quote: None });
    }

    /// The texts on screen, without the notes.
    fn texts(&self) -> Vec<String> {
        self.chat().messages.into_iter().filter(|m| m.note.is_none()).map(|m| m.text).collect()
    }

    fn notes(&self) -> Vec<String> {
        self.chat().messages.into_iter().filter_map(|m| Some(format!("{} {}", m.note?, m.name))).collect()
    }

    fn later(&self, by: i64) {
        self.engine.skew.fetch_add(by, Ordering::Relaxed);
    }

    fn device(&self) -> String {
        self.engine.store.read().unwrap().device.unwrap().signs_as().id()
    }

    fn accept(&self) {
        self.engine.invitations().unwrap();
        let invitation = self.view().invitations.remove(0);
        self.act(Action::Answer { invitation, accept: true });
    }
}

fn all_later(people: &[&Person], by: i64) {
    people.iter().for_each(|p| p.later(by));
}

/// Ana's chat, with the others in it.
fn chat_of<const N: usize>(world: &Arc<World>, days: u32, others: [&str; N]) -> (Person, [Person; N]) {
    let ana = world.person("ana");
    let id = ana.act(Action::Create { name: "My shop".into(), repo: None, days }).unwrap();
    let others = others.map(|login| {
        let person = world.person(login);
        ana.act(Action::Invite { chat: id.clone(), login: login.into() });
        person.accept();
        ana.sync();
        person.sync();
        person
    });
    ana.sync();
    others.iter().for_each(Person::sync);
    (ana, others)
}

#[test]
fn two_people_talk() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    assert_eq!(theo.chat().name, "My shop");
    assert!(ana.chat().invited.is_empty());

    ana.say("Hello");
    theo.sync();
    assert_eq!(theo.texts(), ["Hello"]);
    assert_eq!(theo.chat().unread, 1);
    theo.act(Action::Read { chat: theo.chat().id });
    assert_eq!(theo.chat().unread, 0);

    let quote = Quote { path: "src/cart.ts".into(), from: 98, to: 101, code: "return 0;".into() };
    theo.act(Action::Send { chat: theo.chat().id, text: "Look".into(), quote: Some(quote.clone()) });
    // At the same moment.
    ana.write("And this");
    ana.calm();
    theo.calm();
    theo.sync();
    ana.sync();
    theo.sync();
    assert_eq!(ana.texts().len(), 3);
    assert_eq!(ana.texts(), theo.texts());
    assert_eq!(ana.chat().messages.iter().find_map(|m| m.quote.clone()), Some(quote));
    assert_eq!(ana.notes(), ["joined theo"]);
    let member = ana.chat().members.into_iter().find(|m| !m.me).unwrap();
    assert_eq!((member.login.as_str(), member.online), ("theo", true));
}

#[test]
fn github_sees_no_text() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    ana.say("the secret text");
    theo.say("the secret answer");
    let objects = world.git(&["cat-file", "--batch-all-objects", "--batch-check=%(objectname) %(objecttype)"]);
    let mut size = BTreeSet::new();
    for line in objects.lines().filter(|l| l.ends_with("blob")) {
        let text = world.git(&["cat-file", "blob", line.split(' ').next().unwrap()]);
        for hidden in ["secret", "My shop", "src/", "\"Me\""] {
            assert!(!text.contains(hidden), "{hidden} in {text}");
        }
        if text.contains("seq") {
            size.insert(text.len());
        }
    }
    assert_eq!(size.len(), 1, "short messages look the same: {size:?}");
    let authors = world.git(&["log", "--all", "--format=%an %ae %cn %ce %s"]);
    assert!(authors.lines().all(|l| l == "Brisa brisa@localhost Brisa brisa@localhost Brisa chat"));
    // Nor is there anything readable on this disk.
    let state = fs::read_to_string(ana.engine.folder().join("state")).unwrap();
    assert!(!state.contains("ana") && !state.contains("chats"));
}

#[test]
fn new_people_read_from_then_on() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 0, ["theo"]);
    ana.say("Before");
    let marta = world.person("marta");
    ana.act(Action::Invite { chat: ana.chat().id, login: "marta".into() });
    assert_eq!(ana.chat().invited, ["marta"]);
    marta.accept();
    assert_eq!(marta.chat().standing, "joining");
    ana.sync();
    marta.sync();
    ana.say("After");
    marta.sync();
    theo.sync();
    assert_eq!(marta.texts(), ["After"]);
    assert_eq!(theo.texts(), ["Before", "After"]);
    assert_eq!(marta.chat().messages[0].note, Some("joined"));
    marta.say("Hi");
    theo.sync();
    assert_eq!(theo.texts(), ["Before", "After", "Hi"]);
}

#[test]
fn only_the_invited_account_comes_in() {
    let world = World::new();
    let (ana, []) = chat_of(&world, 3, []);
    ana.act(Action::Invite { chat: ana.chat().id, login: "theo".into() });

    // Someone else with access to the repository says that they are Theo.
    let eve = world.person("eve");
    world.accounts.lock().unwrap().members.insert("eve".into());
    eve.engine.identity().unwrap();
    eve.engine.store.with(|s| { s.login = "theo".into(); s.repos.entry(REPO.into()).or_default().join = true; Ok(()) }).unwrap();
    eve.sync();
    assert!(world.branches().iter().any(|b| b.contains("/j-")), "the request is there");
    ana.sync();
    ana.say("For Theo");
    eve.sync();
    assert_eq!(eve.chat().standing, "joining");
    assert!(eve.texts().is_empty());
    assert_eq!(ana.chat().members.len(), 1);

    // The real one still can.
    let theo = world.person("theo");
    theo.accept();
    ana.sync();
    theo.sync();
    ana.say("Welcome");
    theo.sync();
    assert_eq!(theo.texts(), ["Welcome"]);
    eve.sync();
    assert_eq!(eve.chat().standing, "out");
}

#[test]
fn a_removed_person_opens_nothing_new() {
    let world = World::new();
    let (ana, [theo, marta]) = chat_of(&world, 3, ["theo", "marta"]);
    ana.say("All three");
    marta.sync();
    let old = marta.engine.store.read().unwrap().chats[0].keys.clone();
    let id = ana.chat().members.into_iter().find(|m| m.login == "marta").unwrap().id;
    ana.act(Action::Remove { chat: ana.chat().id, id });
    assert!(!world.accounts.lock().unwrap().members.contains("marta"));
    ana.say("Two of us");
    theo.sync();
    assert_eq!(theo.texts(), ["All three", "Two of us"]);
    marta.sync();
    assert_eq!(marta.chat().standing, "out");
    // Also with the keys that a changed Brisa would have kept.
    marta.engine.store.with(|s| { s.chats[0].keys = old; Ok(()) }).unwrap();
    assert!(!marta.texts().contains(&"Two of us".to_owned()));

    // And what she still pushes is not shown.
    marta.engine.store.with(|s| { s.chats[0].standing = Standing::In; Ok(()) }).unwrap();
    marta.write("Still here");
    marta.calm();
    let _ = marta.engine.sync(REPO);
    theo.sync();
    assert_eq!(theo.texts(), ["All three", "Two of us"]);
}

#[test]
fn leaving_and_coming_back() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    theo.act(Action::Leave { chat: theo.chat().id });
    assert!(theo.view().chats.is_empty());
    ana.sync();
    assert_eq!(ana.chat().members.len(), 1);
    assert_eq!(ana.notes(), ["joined theo", "gone theo"]);

    ana.act(Action::Invite { chat: ana.chat().id, login: "theo".into() });
    theo.engine.invitations().unwrap();
    // He still has access, so the invitation is in the chat itself.
    theo.sync();
    let invitation = theo.view().invitations.remove(0);
    assert_eq!((invitation.id, invitation.by.as_str()), (0, "ana"));
    theo.act(Action::Answer { invitation, accept: true });
    ana.sync();
    theo.sync();
    ana.sync();
    theo.say("Back");
    ana.sync();
    assert_eq!(ana.texts(), ["Back"]);
    assert_eq!(ana.chat().members.len(), 2);
}

#[test]
fn the_owner_can_leave() {
    let world = World::new();
    let (ana, [theo, marta]) = chat_of(&world, 3, ["theo", "marta"]);
    ana.act(Action::Leave { chat: ana.chat().id });
    assert!(ana.view().chats.is_empty());
    theo.sync();
    marta.sync();
    theo.sync();
    theo.say("Still works");
    marta.sync();
    assert_eq!(marta.texts(), ["Still works"]);
}

#[test]
fn messages_disappear_for_good() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    ana.say("Old");
    theo.sync();
    let everything: BTreeMap<String, String> =
        world.branches().into_iter().map(|b| (b.clone(), world.git(&["rev-parse", &b]))).collect();
    all_later(&[&ana, &theo], 71 * HOUR);
    theo.engine.expire().unwrap();
    assert_eq!(theo.texts(), ["Old"]);
    ana.say("New");
    theo.sync();
    let kept = theo.kept.0.lock().unwrap().clone();
    let file = fs::read(theo.engine.folder().join("state")).unwrap();
    all_later(&[&ana, &theo], 3 * HOUR);
    theo.engine.expire().unwrap();
    assert_eq!(theo.texts(), ["New"]);

    // A clock that is set back, with the whole old repository at hand, brings nothing back.
    theo.later(-74 * HOUR);
    theo.engine.cache().clear();
    assert!(!theo.texts().contains(&"Old".to_owned()));
    assert!(everything.values().all(|commit| !world.git(&["cat-file", "-t", commit]).is_empty()));
    theo.later(74 * HOUR);

    // Nor does an old copy of the file, whose key is gone.
    let now = theo.kept.0.lock().unwrap().clone();
    assert_ne!(kept, now);
    fs::write(theo.engine.folder().join("state"), file).unwrap();
    let again = Store::new(theo.engine.folder().to_owned(), Box::new(theo.kept.clone()));
    assert!(again.read().is_err());
}

#[test]
fn a_computer_that_was_off_for_long() {
    let world = World::new();
    let (ana, [theo, marta]) = chat_of(&world, 3, ["theo", "marta"]);
    all_later(&[&ana, &theo, &marta], 10 * 24 * HOUR);
    // The key changed while Theo was away, and time went by.
    let id = ana.chat().members.into_iter().find(|m| m.login == "marta").unwrap().id;
    ana.act(Action::Remove { chat: ana.chat().id, id });
    all_later(&[&ana, &theo], 5 * 24 * HOUR);
    ana.say("Welcome back");
    theo.sync();
    assert_eq!(theo.texts(), ["Welcome back"]);
    theo.say("Thanks");
    ana.sync();
    assert_eq!(ana.texts(), ["Welcome back", "Thanks"]);
}

#[test]
fn expired_messages_leave_the_branch() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 1, ["theo"]);
    ana.say("one");
    ana.say("two");
    theo.sync();
    let name = branch(&ana.chat().id, &format!("d-{}", ana.device()));
    all_later(&[&ana, &theo], 30 * HOUR);
    ana.say("three");
    let files = world.git(&["ls-tree", "-r", "--name-only", &name]);
    // The last one before stays, sealed for good, for its number.
    assert_eq!(files, "hello.json\nm/0/2.json\nm/0/3.json");
    assert_eq!(world.git(&["rev-list", "--count", &name]), "1");
    theo.sync();
    assert_eq!(theo.texts(), ["three"]);
    assert_eq!(theo.chat().damage, None);
}

#[test]
fn another_time_for_messages() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 0, ["theo"]);
    ana.say("Before");
    all_later(&[&ana, &theo], 48 * HOUR);
    ana.say("Yesterday");
    all_later(&[&ana, &theo], 12 * HOUR);
    theo.sync();
    assert_eq!(theo.texts(), ["Before", "Yesterday"]);
    // Shorter counts at once.
    ana.act(Action::Days { chat: ana.chat().id, days: 1 });
    theo.sync();
    assert_eq!((ana.texts(), theo.texts()), (vec!["Yesterday".to_owned()], vec!["Yesterday".to_owned()]));
    assert_eq!(theo.chat().days, 1);
    // Longer only for what comes.
    ana.act(Action::Days { chat: ana.chat().id, days: 30 });
    ana.say("Longer");
    all_later(&[&ana, &theo], 24 * HOUR);
    theo.sync();
    assert_eq!(theo.texts(), ["Longer"]);
}

#[test]
fn damage_is_undone() {
    let world = World::new();
    let (ana, [theo, marta]) = chat_of(&world, 3, ["theo", "marta"]);
    ana.say("one");
    ana.say("two");
    theo.sync();
    marta.sync();
    let id = ana.chat().id;
    let name = branch(&id, &format!("d-{}", ana.device()));
    let good = world.git(&["rev-parse", &name]);
    let control = branch(&id, "control");
    let entries = world.git(&["rev-parse", &control]);

    // Deleted, cut short, and replaced, with its author away.
    let main = world.git(&["rev-parse", "main"]);
    for bad in [None, Some(format!("{name}~1")), Some(main)] {
        match &bad {
            None => world.git(&["update-ref", "-d", &format!("refs/heads/{name}")]),
            Some(bad) => world.git(&["update-ref", &format!("refs/heads/{name}"), bad]),
        };
        theo.sync();
        assert_eq!(world.git(&["rev-parse", &name]), good, "{bad:?}");
        assert!(theo.chat().damage.is_some());
        theo.act(Action::Dismiss { chat: id.clone() });
        // Another one that looks later finds nothing to do.
        let before = world.pushes();
        marta.sync();
        assert_eq!(world.pushes(), before);
        assert_eq!(marta.chat().damage, None);
        assert_eq!(theo.texts(), ["one", "two"]);
    }
    world.git(&["update-ref", &format!("refs/heads/{control}"), &format!("{control}~1")]);
    marta.sync();
    assert_eq!(world.git(&["rev-parse", &control]), entries);
    ana.sync();
    assert_eq!(ana.texts(), ["one", "two"]);
}

#[test]
fn junk_is_not_taken() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    let id = ana.chat().id;
    let big = world.folder.join("big");
    fs::write(&big, vec![7u8; 3 << 20]).unwrap();
    let blob = world.git(&["hash-object", "-w", big.to_str().unwrap()]);
    let index = world.folder.join("index");
    let run = |args: &[&str]| {
        let out = Command::new("git").arg("--git-dir").arg(world.remote()).args(args).env("GIT_INDEX_FILE", &index).output().unwrap();
        assert!(out.status.success());
        String::from_utf8_lossy(&out.stdout).trim().to_owned()
    };
    run(&["read-tree", "--empty"]);
    run(&["update-index", "--add", "--cacheinfo", &format!("100644,{blob},hello.json")]);
    let tree = run(&["write-tree"]);
    let commit = world.git(&["commit-tree", &tree, "-m", "junk"]);
    for name in [branch(&id, &format!("d-{}", "a".repeat(32))), branch(&id, "d-../x").replace("..", "dots"), "other/branch".into()] {
        world.git(&["update-ref", &format!("refs/heads/{name}"), &commit]);
    }
    theo.sync();
    theo.sync();
    let copy = fs::read_dir(theo.engine.folder().join("repos")).unwrap().next().unwrap().unwrap().path();
    let size: u64 = git(&copy, &["count-objects", "-v"]).lines().filter_map(|l| l.strip_prefix("size")?.split(": ").nth(1)?.parse::<u64>().ok()).sum();
    assert!(size < 1000, "{size} KiB");
    assert!(git(&copy, &["for-each-ref", "refs/seen/"]).lines().all(|l| !l.contains("aaaa") && !l.contains("other")));
    ana.say("Fine");
    theo.sync();
    assert_eq!(theo.texts(), ["Fine"]);
}

#[test]
fn a_forged_or_moved_message_is_not_shown_as_real() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    ana.say("Pay 10");
    theo.say("Ok");
    ana.sync();
    // Theo puts one of Ana's messages in his own branch, and one of his own under another number.
    let id = ana.chat().id;
    let (a, t) = (branch(&id, &format!("d-{}", ana.device())), branch(&id, &format!("d-{}", theo.device())));
    let list = world.git(&["ls-tree", "-r", &t]);
    let theirs = world.git(&["rev-parse", &format!("{a}:m/0/1.json")]);
    let own = world.git(&["rev-parse", &format!("{t}:m/0/1.json")]);
    let index = world.folder.join("index");
    let run = |args: &[&str]| {
        let out = Command::new("git").arg("--git-dir").arg(world.remote()).args(args).env("GIT_INDEX_FILE", &index).output().unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8_lossy(&out.stdout).trim().to_owned()
    };
    assert!(!list.is_empty());
    run(&["read-tree", &t]);
    run(&["update-index", "--add", "--cacheinfo", &format!("100644,{theirs},m/0/2.json"), "--cacheinfo", &format!("100644,{own},m/0/3.json")]);
    let commit = world.git(&["commit-tree", &run(&["write-tree"]), "-p", &t, "-m", "x"]);
    world.git(&["update-ref", &format!("refs/heads/{t}"), &commit]);
    ana.sync();
    assert_eq!(ana.texts(), ["Pay 10", "Ok"]);
}

#[test]
fn the_repository_stays_empty() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    assert_eq!(world.git(&["ls-tree", "-r", "--name-only", "main"]), README);
    assert_eq!(world.git(&["show", "main:README.md"]), README_TEXT.trim());
    let blob = world.git(&["rev-parse", "main:README.md"]);
    let index = world.folder.join("index");
    let run = |args: &[&str]| {
        let out = Command::new("git").arg("--git-dir").arg(world.remote()).args(args).env("GIT_INDEX_FILE", &index).output().unwrap();
        String::from_utf8_lossy(&out.stdout).trim().to_owned()
    };
    run(&["read-tree", "main"]);
    run(&["update-index", "--add", "--cacheinfo", &format!("100644,{blob},code.ts")]);
    let commit = world.git(&["commit-tree", &run(&["write-tree"]), "-p", "main", "-m", "x"]);
    world.git(&["update-ref", "refs/heads/main", &commit]);
    theo.sync();
    assert_eq!(world.git(&["rev-parse", "main"]), commit, "only its administrator does");
    ana.sync();
    assert_eq!(world.git(&["ls-tree", "-r", "--name-only", "main"]), README);
    assert_eq!(world.git(&["rev-parse", "main~1"]), commit, "with a new commit");
}

#[test]
fn a_repository_that_does_not_suit() {
    let world = World::new();
    world.make();
    let ana = world.person("ana");
    let index = world.folder.join("index");
    let run = |args: &[&str]| {
        let out = Command::new("git").arg("--git-dir").arg(world.remote()).args(args).env("GIT_INDEX_FILE", &index).output().unwrap();
        String::from_utf8_lossy(&out.stdout).trim().to_owned()
    };
    let file = world.folder.join("file");
    fs::write(&file, "code").unwrap();
    let blob = world.git(&["hash-object", "-w", file.to_str().unwrap()]);
    run(&["update-index", "--add", "--cacheinfo", &format!("100644,{blob},code.ts")]);
    let commit = world.git(&["commit-tree", &run(&["write-tree"]), "-m", "x"]);
    world.git(&["update-ref", "refs/heads/main", &commit]);
    let why = |person: &Person| match person.engine.create("x", Some(REPO), 3) {
        Err(Failure::Message { message }) => message,
        other => panic!("{other:?}"),
    };
    assert_eq!(why(&ana), "This repository has files. Pick an empty one.");
    assert_eq!(world.git(&["rev-parse", "main"]), commit, "and it was left alone");
    assert_eq!(why(&world.person("theo")), "Only its administrator can invite people. Pick one of yours.");
    world.accounts.lock().unwrap().public = true;
    assert_eq!(why(&ana), "This repository is public. Pick a private one.");
}

/// What the thread of a new computer does: it finds its chats and asks, the other answers.
fn link(old: &Person, new: &Person) {
    new.engine.invitations().unwrap();
    assert_eq!(new.view().elsewhere, Some("asked"));
    old.sync();
    new.sync();
    old.sync();
    same_number(old, new);
    old.act(Action::GiveChats);
    new.sync();
}

fn number_of_old(old: &Person) -> Option<String> {
    old.view().asks.and_then(|a| a.digits)
}

fn same_number(old: &Person, new: &Person) {
    assert!(new.view().chats.is_empty(), "nothing before the person confirms");
    assert!(new.view().digits.is_some());
    assert_eq!(number_of_old(old), new.view().digits);
}

#[test]
fn another_computer_of_the_same_person() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    ana.say("Earlier");
    theo.sync();
    let laptop = world.computer("theo", "laptop");
    link(&theo, &laptop);
    assert_eq!(laptop.view().chats.len(), 1);
    assert_eq!(laptop.texts(), ["Earlier"]);
    assert!(!world.branches().iter().any(|b| b.starts_with("link/")));
    assert_eq!(laptop.view().elsewhere, None);
    assert_eq!(theo.view().added.len(), 1);
    theo.act(Action::Added);
    assert!(theo.view().added.is_empty());

    // Both write at once.
    theo.write("from one");
    laptop.write("from two");
    theo.calm();
    laptop.calm();
    theo.sync();
    laptop.sync();
    ana.sync();
    theo.sync();
    assert_eq!(ana.texts().len(), 3);
    assert_eq!(ana.texts(), theo.texts());
    assert!(theo.chat().messages.iter().filter(|m| m.note.is_none()).skip(1).all(|m| m.me));
    assert_eq!(ana.chat().members.len(), 2);
    // A new key reaches both.
    ana.act(Action::Days { chat: ana.chat().id, days: 7 });
    ana.say("New key");
    theo.sync();
    laptop.sync();
    assert_eq!((theo.texts().last().unwrap().as_str(), laptop.texts().last().unwrap().as_str()), ("New key", "New key"));
}

/// Eve can write to the repository, and copies what Theo's computers say to each other.
#[test]
fn someone_else_cannot_pose_as_another_computer() {
    let world = World::new();
    let (_ana, [theo, eve]) = chat_of(&world, 3, ["theo", "eve"]);
    let pushed_by = |login: &str, from: &str, to: &str| {
        let hash = world.git(&["rev-parse", from]);
        world.git(&["update-ref", &format!("refs/heads/{to}"), &hash]);
        let line = format!("{login} refs/heads/{to} {hash}\n");
        let log = world.remote().join("activity");
        fs::write(&log, fs::read_to_string(&log).unwrap() + &line).unwrap();
    };
    let links = |end: &str| world.branches().into_iter().filter(|b| b.starts_with("link/") && b.ends_with(end)).collect::<Vec<_>>();

    // An ask that says it is from Theo, pushed by Eve.
    let posing = world.computer("theo", "posing");
    posing.engine.invitations().unwrap();
    let ask = links("/new").remove(0);
    let hash = world.git(&["rev-parse", &ask]);
    let log = world.remote().join("activity");
    let theirs = fs::read_to_string(&log).unwrap().replace(&format!("theo refs/heads/{ask} {hash}"), &format!("eve refs/heads/{ask} {hash}"));
    fs::write(&log, theirs).unwrap();
    theo.sync();
    assert!(links("/old").is_empty());
    assert!(theo.view().added.is_empty());
    world.git(&["update-ref", "-d", &format!("refs/heads/{ask}")]);

    // An answer from Eve is thrown away, and Theo's own arrives.
    let laptop = world.computer("theo", "laptop");
    laptop.engine.invitations().unwrap();
    let ask = links("/new").remove(0);
    pushed_by("eve", &ask, &ask.replace("/new", "/old"));
    laptop.sync();
    assert!(laptop.view().chats.is_empty());
    assert!(links("/old").is_empty());
    link(&theo, &laptop);
    assert_eq!(laptop.view().chats.len(), 1);
    drop(eve);
}

#[test]
fn computers_that_are_never_on_together() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 7, ["theo"]);
    ana.say("Earlier");
    theo.sync();
    let laptop = world.computer("theo", "laptop");
    laptop.engine.invitations().unwrap();
    all_later(&[&ana, &theo, &laptop], 20 * HOUR);
    theo.sync();
    all_later(&[&ana, &theo, &laptop], 20 * HOUR);
    laptop.sync();
    theo.sync();
    same_number(&theo, &laptop);
    let first = number_of_old(&theo);

    // Nobody confirmed for hours, so there is another number, which is good for as long.
    all_later(&[&ana, &theo, &laptop], 2 * HOUR);
    for person in [&laptop, &laptop, &theo, &theo, &laptop, &theo] {
        person.sync();
    }
    same_number(&theo, &laptop);
    assert_ne!(number_of_old(&theo), first);
    theo.act(Action::GiveChats);
    all_later(&[&ana, &theo, &laptop], 20 * HOUR);
    laptop.sync();
    assert_eq!(laptop.texts(), ["Earlier"]);

    // The answer waits while the chat gets a new key, so it is of no use anymore.
    let phone = world.computer("theo", "phone");
    phone.later(62 * HOUR);
    phone.engine.invitations().unwrap();
    theo.calm();
    theo.sync();
    phone.sync();
    theo.sync();
    theo.act(Action::GiveChats);
    ana.act(Action::Days { chat: ana.chat().id, days: 3 });
    ana.say("New key");
    phone.sync();
    assert!(phone.view().chats.is_empty());
    theo.sync();
    phone.sync();
    assert_eq!(phone.texts().last().unwrap(), "New key");
}

#[test]
fn the_person_says_no() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    let laptop = world.computer("theo", "laptop");
    laptop.engine.invitations().unwrap();
    for person in [&theo, &laptop, &theo] {
        person.sync();
    }
    theo.act(Action::RefuseChats);
    assert!(theo.view().asks.unwrap().refused);
    laptop.sync();
    assert_eq!((laptop.view().elsewhere, laptop.view().digits), (Some("refused"), None));
    assert!(!world.branches().iter().any(|b| b.starts_with("link/")));
    // It does not insist by itself.
    laptop.engine.invitations().unwrap();
    laptop.sync();
    theo.sync();
    assert!(!world.branches().iter().any(|b| b.starts_with("link/")));
    assert!(theo.view().asks.unwrap().refused, "until it was read");
    laptop.act(Action::FetchMine);
    link(&theo, &laptop);
    assert_eq!(laptop.view().chats.len(), 1);
    drop(ana);
}

/// Someone in Theo's GitHub account asks at the same time as his laptop.
#[test]
fn one_number_at_a_time() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    let laptop = world.computer("theo", "laptop");
    let between = world.computer("theo", "between");
    laptop.engine.invitations().unwrap();
    between.engine.invitations().unwrap();
    for person in [&theo, &laptop, &between, &theo, &laptop, &between, &theo] {
        person.sync();
    }
    // One at a time: only one of them has a number, and it is the one that Theo sees.
    let shown: Vec<String> = [&laptop, &between].iter().filter_map(|p| p.view().digits).collect();
    assert_eq!(shown, [number_of_old(&theo).unwrap()]);
    assert!(laptop.view().chats.is_empty() && between.view().chats.is_empty());
    theo.act(Action::RefuseChats);
    laptop.sync();
    between.sync();
    assert!(laptop.view().chats.is_empty() && between.view().chats.is_empty());
    drop(ana);
}

/// Each number is a guess for someone in between, so there are not many.
#[test]
fn numbers_run_out() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    theo.engine.store.with(|s| { s.numbers = vec![theo.engine.now(); 30]; Ok(()) }).unwrap();
    let laptop = world.computer("theo", "laptop");
    laptop.engine.invitations().unwrap();
    theo.sync();
    assert!(theo.view().asks.is_none());
    all_later(&[&ana, &theo, &laptop], 25 * HOUR);
    theo.sync();
    assert!(theo.view().asks.is_some());
}

/// Chats that come later reach the other computers too.
#[test]
fn a_later_chat_reaches_every_computer() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    let laptop = world.computer("theo", "laptop");
    link(&theo, &laptop);
    let second = ana.act(Action::Create { name: "Second".into(), repo: None, days: 3 }).unwrap();
    ana.act(Action::Invite { chat: second.clone(), login: "theo".into() });
    laptop.sync();
    let invitation = laptop.view().invitations.remove(0);
    laptop.act(Action::Answer { invitation, accept: true });
    ana.sync();
    laptop.sync();
    assert_eq!(laptop.view().chats.len(), 2);
    theo.sync();
    assert_eq!(theo.view().chats.len(), 1);
    laptop.sync();
    theo.sync();
    assert_eq!(theo.view().chats.len(), 2);

    // A chat that was left does not come back from the other one.
    theo.act(Action::Leave { chat: second.clone() });
    theo.sync();
    laptop.sync();
    theo.sync();
    assert_eq!(theo.view().chats.len(), 1);
    ana.sync();
    laptop.sync();
    assert_eq!(laptop.view().chats.iter().filter(|c| c.standing == "in").count(), 1);
}

#[test]
fn accepted_on_the_page_of_github() {
    let world = World::new();
    let ana = world.person("ana");
    let id = ana.act(Action::Create { name: "My shop".into(), repo: None, days: 3 }).unwrap();
    ana.act(Action::Invite { chat: id, login: "theo".into() });
    let theo = world.person("theo");
    let number = theo.engine.hub.invitations().unwrap()[0].id;
    theo.engine.hub.answer(number, true).unwrap();
    assert!(theo.engine.invitations().unwrap());
    assert!(theo.kept.0.lock().unwrap().is_none(), "nothing is saved for only looking");
    let invitation = theo.view().invitations.remove(0);
    assert_eq!((invitation.id, invitation.by.as_str()), (0, "ana"));
    theo.act(Action::Answer { invitation, accept: true });
    ana.sync();
    theo.sync();
    assert_eq!(theo.chat().name, "My shop");
}

#[test]
fn a_computer_that_began_on_its_own() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    let laptop = world.computer("ana", "laptop");
    laptop.engine.invitations().unwrap();
    laptop.act(Action::GoApart);
    assert_eq!(laptop.view().elsewhere, None);
    assert!(!world.branches().iter().any(|b| b.starts_with("link/")));
    laptop.act(Action::Create { name: "Mine".into(), repo: None, days: 3 });
    laptop.sync();
    assert_eq!(laptop.view().chats.len(), 1);
    ana.sync();
    assert_eq!(ana.view().chats.len(), 1);
    assert_eq!(ana.view().elsewhere, Some("apart"));
    drop(theo);
}

#[test]
fn keys_in_a_file() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 0, ["theo"]);
    ana.say("Earlier");
    theo.sync();
    let file = theo.engine.export("a long password", 64).unwrap();
    assert!(!file.contains("My shop") && !file.contains(REPO));
    let laptop = world.computer("theo", "laptop");
    assert!(laptop.engine.import(&file, "another password").is_err());
    laptop.engine.import(&file, "a long password").unwrap();
    assert_eq!(laptop.texts(), ["Earlier"]);
    laptop.say("From the file");
    ana.sync();
    assert_eq!(ana.texts(), ["Earlier", "From the file"]);
    // The next key is for it too.
    ana.act(Action::Days { chat: ana.chat().id, days: 7 });
    ana.say("Now 7 days");
    laptop.sync();
    assert_eq!(laptop.texts().last().unwrap(), "Now 7 days");
    theo.sync();
    assert!(theo.engine.export("a long password", 64).is_err(), "it would keep them alive");
}

#[test]
fn profiles_and_who_is_online() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    let other = |p: &Person| p.chat().members.into_iter().find(|m| !m.me).unwrap();
    let mut profile = theo.view().profile.unwrap();
    profile.name = "Theo B".into();
    theo.act(Action::Profile { profile: profile.clone() });
    theo.sync();
    ana.sync();
    assert_eq!((other(&ana).name, other(&ana).login), ("Theo B".into(), "theo".into()));
    assert_eq!(ana.notes(), ["joined Theo B", "renamed Theo B"]);
    profile.name = "ANA".into();
    assert!(act(&theo.engine, Action::Profile { profile: profile.clone() }).is_err(), "someone has it");

    assert!(other(&ana).online);
    // After a crash.
    ana.later(8 * HOUR / 60);
    assert!(!other(&ana).online);
    theo.later(8 * HOUR / 60);
    theo.sync();
    ana.sync();
    assert!(other(&ana).online);
    theo.engine.goodbye().unwrap();
    for _ in 0..50 {
        std::thread::sleep(std::time::Duration::from_millis(50));
        ana.sync();
        if !other(&ana).online {
            break;
        }
    }
    assert!(!other(&ana).online);
    assert!(other(&ana).seen.is_some());

    // Hidden: nothing is pushed for it.
    profile.name = "Theo B".into();
    profile.online = false;
    theo.act(Action::Profile { profile });
    theo.sync();
    let before = world.pushes();
    theo.later(HOUR);
    theo.sync();
    assert_eq!(world.pushes(), before);
    ana.sync();
    assert_eq!(other(&ana).seen, None);
}

#[test]
fn the_limit_of_pushes() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    all_later(&[&ana, &theo], 6 * HOUR / 60);
    ana.sync();
    all_later(&[&ana, &theo], HOUR / 60);
    let before = world.pushes();
    for n in 0..20 {
        ana.write(&format!("{n}"));
        ana.sync();
        ana.later(1000);
    }
    assert!(world.pushes() - before <= 6, "{}", world.pushes() - before);
    let chat = ana.chat();
    assert!(chat.used.len() <= chat.limit);
    assert_eq!(chat.used.len(), world.pushes() - before);
    assert!(chat.messages.iter().any(|m| m.state == Some("sending")), "some wait");
    ana.later(60_000);
    ana.sync();
    theo.sync();
    assert_eq!(theo.texts(), (0..20).map(|n| n.to_string()).collect::<Vec<_>>());
}

#[test]
fn an_answer_never_shows_above_its_question() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    ana.say("Question");
    theo.later(-HOUR / 2);
    theo.sync();
    theo.say("Answer");
    ana.sync();
    assert_eq!(ana.texts(), ["Question", "Answer"]);
}

#[test]
fn offline_messages_wait() {
    let world = World::new();
    let (ana, [theo]) = chat_of(&world, 3, ["theo"]);
    let (here, away) = (world.remote(), world.folder.join("away"));
    fs::rename(&here, &away).unwrap();
    ana.write("Later");
    assert!(ana.engine.sync(REPO).is_err());
    let chat = ana.chat();
    assert_eq!(chat.messages.last().unwrap().state, Some("failed"));
    assert!(!chat.problem.is_empty());
    fs::rename(&away, &here).unwrap();
    ana.calm();
    ana.sync();
    theo.sync();
    assert_eq!(theo.texts(), ["Later"]);
    assert_eq!(ana.chat().messages.iter().filter(|m| m.text == "Later").count(), 1);
}

#[test]
fn too_long() {
    let world = World::new();
    let (ana, []) = chat_of(&world, 3, []);
    let chat = ana.chat().id;
    assert!(act(&ana.engine, Action::Send { chat, text: "x".repeat(40_000), quote: None }).is_err());
}
