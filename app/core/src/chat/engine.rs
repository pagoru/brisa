//! Keeps the chats of this computer and those on GitHub the same. One round reads the branches, checks what changed,
//! works out what this computer has to say and pushes it. See docs/chat-protocol.md.

use super::{
    Failure,
    cache::{Cached, branch, here_about, name_about, parts, profile_about, read_controls, read_hello},
    crypto::{Public, Secret, hash, hex, random},
    hub::Hub,
    repo::{Push, Remote, Repo, Tree},
    state::{Change, Chat, Inbox, Invited, Repo as RepoState, Standing, State, Store, Waiting},
    wire::{self, Cert, Control, Hello, Here, Join, Keys, Letter, Member, Presence, Profile, Signed, letter_at, letter_path, oldest},
};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    path::PathBuf,
    sync::{
        Mutex, MutexGuard,
        atomic::{AtomicI64, Ordering},
    },
    time::{SystemTime, UNIX_EPOCH},
};

type Result<T> = std::result::Result<T, Failure>;

/// GitHub's recommendation for one repository, shared by everyone in it:
/// https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits
pub const PUSHES: usize = 6;
pub const PER: u64 = 60_000;
/// From this many on, messages written close together wait for one push.
const CROWDED: usize = 3;
/// The least time between two online marks, in milliseconds.
const HERE_EVERY: u64 = 5 * 60_000;
/// How long a key for one delivery stays after its replacement was published, for a delivery already on its way.
const GRACE: u64 = 12 * 3600;
/// Computers that nobody has vouched for yet, looked at in one round.
const STRANGERS: usize = 32;

pub const README: &str = "README.md";
pub const README_TEXT: &str = include_str!("README-of-the-repository.md");

pub struct Engine {
    pub store: Store,
    folder: PathBuf,
    pub hub: Box<dyn Hub>,
    cache: Mutex<HashMap<String, Cached>>,
    /// Branches that did not hold, with the commit and the number of entries of the chat at that time.
    pub(super) refused: Mutex<HashSet<(String, String, usize)>>,
    /// Invitations to repositories that this account cannot read yet.
    pub found: Mutex<Vec<Invited>>,
    /// Repositories with chats of this account that were not asked for yet, since that needs the keychain or a password.
    pub elsewhere: Mutex<BTreeSet<String>>,
    /// Repositories with chats of this account that cannot come here.
    pub apart: Mutex<BTreeSet<String>>,
    /// For tests, in milliseconds.
    pub skew: AtomicI64,
}

/// What a push was for, done once it arrived.
enum After {
    Nothing,
    Control { chat: String, changes: usize },
    Own { chat: String, hello: Option<u64>, sent: Vec<String> },
    Here { on: bool },
    Join,
}

struct Plan {
    push: Push,
    after: After,
    /// How it counts against the limit; see `allowed`.
    kind: Kind,
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    /// What somebody asked for or waits for.
    Now,
    Letters,
    Here,
}

struct Damage {
    chat: String,
    branch: String,
    ours: String,
    theirs: Option<String>,
}

/// An invited account that GitHub confirmed.
struct Arrival {
    chat: String,
    join: Join,
    branch: String,
    commit: String,
}

pub fn repo_key(slug: &str) -> String {
    hex(&hash("repository", &[slug.to_lowercase().as_bytes()])[..12])
}

/// When letters may go: at once while there is room, together when it gets crowded, and never past the limit.
pub fn allowed(repo: &RepoState, now: u64) -> u64 {
    let recent: Vec<u64> = repo.pushes.iter().copied().filter(|at| at + PER > now).collect();
    if recent.len() >= PUSHES {
        // Free once enough of them are a minute old.
        let mut sorted = recent;
        sorted.sort_unstable();
        return sorted[sorted.len() - PUSHES] + PER;
    }
    if recent.len() >= CROWDED { now.max(repo.own_push + PER / PUSHES as u64) } else { now }
}

fn others(owners: &Control, who: &Public) -> bool {
    owners.members.iter().any(|m| m.who != *who)
}

impl Engine {
    pub fn new(folder: PathBuf, store: Store, hub: Box<dyn Hub>) -> Self {
        Self { store, folder, hub, cache: Mutex::default(), refused: Mutex::default(), found: Mutex::default(), elsewhere: Mutex::default(), apart: Mutex::default(), skew: AtomicI64::new(0) }
    }

    /// Milliseconds.
    pub fn now(&self) -> u64 {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64);
        (now + self.skew.load(Ordering::Relaxed)).max(0) as u64
    }

    pub fn folder(&self) -> &std::path::Path {
        &self.folder
    }

    pub fn hour(&self) -> u64 {
        self.now() / 3_600_000
    }

    pub fn cache(&self) -> MutexGuard<'_, HashMap<String, Cached>> {
        self.cache.lock().unwrap()
    }

    pub fn repo(&self, slug: &str) -> Result<Repo> {
        let folder = self.folder.join("repos").join(format!("{}.git", repo_key(slug)));
        Ok(Repo::open(&folder, &self.hub.url(slug), self.hub.auth())?)
    }

    /// The keys of the person and this computer, made on the first use.
    pub fn identity(&self) -> Result<()> {
        let state = self.store.read()?;
        let login = if state.login.is_empty() { self.hub.login()? } else { state.login.clone() };
        self.store.with(|state| {
            if state.person.is_none() {
                state.person = Some(Secret::new()?);
            }
            if state.device.is_none() {
                state.device = Some(Secret::new()?);
            }
            state.login = login.clone();
            state.profile.get_or_insert_with(|| Profile {
                name: login.clone(),
                tone: [255, 295, 350, 25, 60, 150, 200][hash("tone", &[login.as_bytes()])[0] as usize % 7],
                picture: String::new(),
                computer: computer(),
                online: true,
                at: 1,
            });
            Ok(())
        })
    }

    /// Brings what is in memory up to date with the local copy.
    pub fn refresh(&self, slug: &str, state: &State) -> Result<()> {
        let repo = self.repo(slug)?;
        let seen = repo.seen()?;
        let mut cache = self.cache();
        for chat in state.chats.iter().filter(|c| c.repo == slug) {
            cache.entry(chat.id.clone()).or_default().refresh(&repo, chat, &seen, self.hour())?;
        }
        Ok(())
    }

    /// One round for a repository. `Err` when GitHub cannot be reached.
    pub fn sync(&self, slug: &str) -> Result<()> {
        let _alone = self.store.alone(&repo_key(slug))?;
        self.sync_alone(slug)
    }

    /// For who has the lock of the repository.
    pub fn sync_alone(&self, slug: &str) -> Result<()> {
        let done = self.rounds(slug);
        let now = self.now();
        self.store.with(|state| {
            let repo = state.repos.entry(slug.to_owned()).or_default();
            repo.checked = now;
            match &done {
                Ok(()) => (repo.problem, repo.failures) = (String::new(), 0),
                Err(Failure::Message { message }) => (repo.problem, repo.failures) = (message.clone(), repo.failures.saturating_add(1)),
                Err(_) => {}
            }
            if done.is_err() {
                state.chats.iter_mut().filter(|c| c.repo == slug).flat_map(|c| &mut c.waiting).for_each(|w| w.failed = true);
            }
            Ok(())
        })?;
        done
    }

    fn rounds(&self, slug: &str) -> Result<()> {
        // A change of the members lets others follow at once: the new key, then what waited for it.
        for _ in 0..4 {
            if !self.round(slug)? {
                break;
            }
        }
        let now = self.now();
        let due = self.store.with(|state| {
            let repo = state.repos.entry(slug.to_owned()).or_default();
            // A new copy has nothing to drop yet.
            let new = repo.tidied == 0;
            let due = repo.tidied + 24 * 3_600_000 < now;
            if due {
                repo.tidied = now;
            }
            Ok(due && !new)
        })?;
        if due {
            self.repo(slug)?.tidy()?;
        }
        Ok(())
    }

    /// Whether something arrived that another round may have to answer.
    fn round(&self, slug: &str) -> Result<bool> {
        let state = self.store.read()?;
        let repo = self.repo(slug)?;
        let remote = repo.remote()?;
        let mut seen = repo.seen()?;

        self.refresh(slug, &state)?;
        self.fetch(slug, &state, &repo, &remote, &seen)?;
        let damage = self.check(slug, &state, &repo, &remote, &mut seen)?;
        self.refresh(slug, &state)?;
        let arrivals = self.arrivals(slug, &state, &repo, &remote)?;
        let invited = self.invited(slug, &state, &repo, &remote)?;

        let plans = self.store.with(|state| {
            self.follow(slug, state, &invited)?;
            self.plan(slug, state, &repo, &remote, &seen, &arrivals, &damage)
        })?;
        let came = self.link(slug, &repo, &remote)?;
        let pushes: Vec<Push> = plans.iter().map(|p| p.push.clone()).collect();
        let arrived = repo.push(&pushes)?;
        if pushes.is_empty() {
            // Chats that came from another computer were not looked at yet.
            return Ok(came);
        }
        for (push, _) in pushes.iter().zip(&arrived).filter(|(_, ok)| **ok) {
            repo.see(&push.branch, push.commit.as_deref())?;
        }
        let who = self.culprits(slug, &damage);
        let now = self.now();
        self.store.with(|state| {
            let known = state.repos.entry(slug.to_owned()).or_default();
            known.pushes.push(now);
            known.own_push = now;
            for (plan, _) in plans.iter().zip(&arrived).filter(|(_, ok)| **ok) {
                self.arrived(slug, state, &plan.after, now);
            }
            for (chat, login) in &who {
                if let Ok(chat) = state.chat(chat) {
                    chat.damage = Some(login.clone());
                }
            }
            Ok(())
        })?;
        // One that was refused met somebody else's push: look again.
        Ok(came || arrived.contains(&false) || plans.iter().any(|p| matches!(p.after, After::Control { .. } | After::Join)))
    }

    fn arrived(&self, slug: &str, state: &mut State, after: &After, now: u64) {
        match after {
            After::Nothing | After::Join => {}
            After::Control { chat, changes } => {
                if let Ok(it) = state.chat(chat) {
                    it.changes.drain(..*changes);
                    if it.standing == Standing::Leaving {
                        state.chats.retain(|c| c.id != *chat);
                    }
                }
            }
            After::Own { chat, hello, sent } => {
                let Ok(it) = state.chat(chat) else { return };
                it.waiting.retain(|w| !sent.contains(&w.body.id));
                if let Some(hello) = hello {
                    it.hello = *hello;
                    it.introduce = false;
                    let last = it.inboxes.len().saturating_sub(1);
                    it.inboxes[..last].iter_mut().for_each(|i| _ = i.replaced.get_or_insert(now / 1000));
                    if it.standing == Standing::Leaving {
                        state.chats.retain(|c| c.id != *chat);
                    }
                }
            }
            After::Here { on } => state.repos.entry(slug.to_owned()).or_default().here = if *on { now } else { 0 },
        }
    }

    /// Downloads the branches that changed and that matter to this computer.
    fn fetch(&self, slug: &str, state: &State, repo: &Repo, remote: &Remote, seen: &BTreeMap<String, String>) -> Result<()> {
        let cache = self.cache();
        let refused = self.refused.lock().unwrap();
        let mut strangers = 0;
        let mut wanted = Vec::new();
        for (name, commit) in &remote.branches {
            let Some((id, rest)) = parts(name) else { continue };
            if seen.get(name) == Some(commit) {
                continue;
            }
            let chat = state.chats.iter().find(|c| c.id == id && c.repo == slug);
            let cached = cache.get(id);
            let entries = cached.map_or(0, |c| c.controls.len());
            if refused.contains(&(name.clone(), commit.clone(), entries)) {
                continue;
            }
            let wants = match (rest.split_at(2), chat) {
                _ if rest == "control" => true,
                (_, None) => false,
                (("d-", device), Some(chat)) if chat.standing == Standing::In => {
                    let known = cached.and_then(|c| Some((c.devices.get(device)?, c.now()?)));
                    match known {
                        Some((device, now)) => now.member(&device.hello.cert.who).is_some(),
                        None => {
                            strangers += 1;
                            strangers <= STRANGERS
                        }
                    }
                }
                (("p-", device), Some(chat)) if chat.standing == Standing::In => cached.is_some_and(|c| c.devices.contains_key(device)),
                (("j-", _), Some(_)) => self.owns(state, cached),
                _ => false,
            };
            if wants {
                wanted.push(name.clone());
            }
        }
        drop(cache);
        drop(refused);
        for some in wanted.chunks(100) {
            repo.fetch(some)?;
        }
        Ok(())
    }

    fn owns(&self, state: &State, cached: Option<&Cached>) -> bool {
        let me = state.person.as_ref().map(Secret::signs_as);
        me.is_some_and(|me| cached.and_then(Cached::now).and_then(|c| c.member(&me)).is_some_and(|m| m.owner))
    }

    /// Takes over what holds. A branch that lost something which can still be read is damage: ours stays, and goes back.
    fn check(&self, slug: &str, state: &State, repo: &Repo, remote: &Remote, seen: &mut BTreeMap<String, String>) -> Result<Vec<Damage>> {
        let mut damage = Vec::new();
        let mut writers: BTreeSet<&str> = BTreeSet::new();
        let mine = state.device.as_ref().map(|d| d.signs_as().id()).unwrap_or_default();
        let ours = |id: &str| state.chats.iter().find(|c| c.id == id && c.repo == slug && c.standing != Standing::Out);

        // Entries first: they say whose messages count.
        let mut names: Vec<String> = remote.branches.keys().chain(seen.keys().filter(|n| !remote.branches.contains_key(*n))).cloned().collect();
        names.sort_by_key(|name| !name.ends_with("/control"));
        let mut lively = false;
        for name in &names {
            let Some((id, rest)) = parts(name) else { continue };
            let theirs = remote.branches.get(name);
            let old = seen.get(name).cloned();
            let old = old.as_ref();
            if theirs == old {
                continue;
            }
            let new = theirs.filter(|theirs| repo.fetched(name).as_ref() == Some(theirs));
            if theirs.is_some() && new.is_none() {
                // Not asked for.
                continue;
            }
            let entries = self.cache().get(id).map_or(0, |c| c.controls.len());
            let holds = new.is_some_and(|new| match rest.split_at(2) {
                _ if rest == "control" => self.control_holds(repo, id, old, new),
                ("d-", device) => self.device_holds(repo, id, device, old, new),
                ("p-", _) => true,
                _ => false,
            });
            if holds {
                let new = new.unwrap();
                repo.see(name, Some(new))?;
                seen.insert(name.clone(), new.clone());
                lively |= rest.starts_with("d-");
                if rest == "control" && let Some(chat) = state.chats.iter().find(|c| c.id == id) {
                    self.cache().entry(id.to_owned()).or_default().refresh(repo, chat, seen, self.hour())?;
                }
                if old.is_some() || rest.starts_with("d-") {
                    writers.extend(rest.get(2..).filter(|d| rest != "control" && *d != mine));
                }
                continue;
            }
            if rest.starts_with("j-") {
                continue;
            }
            if let Some(new) = new {
                self.refused.lock().unwrap().insert((name.clone(), new.clone(), entries));
            }
            let (Some(old), Some(chat)) = (old, ours(id)) else { continue };
            // What someone who left had is not kept up for them.
            let counts = rest == "control" || rest.strip_prefix("d-").is_some_and(|d| {
                let cache = self.cache();
                let cached = cache.get(id);
                cached.and_then(|c| c.now()?.member(&c.devices.get(d)?.hello.cert.who)).is_some()
            });
            if counts && chat.standing != Standing::Joining {
                damage.push(Damage { chat: id.to_owned(), branch: name.clone(), ours: old.clone(), theirs: theirs.cloned() });
            }
        }
        let now = self.now();
        self.store.with(|state| {
            let known = state.repos.entry(slug.to_owned()).or_default();
            known.pushes.retain(|at| at + PER > now);
            // One for each computer that wrote. When exactly is not known: now is the careful guess.
            known.pushes.extend(writers.iter().map(|_| now));
            if lively {
                known.lively = now;
            }
            Ok(())
        })?;
        Ok(damage)
    }

    fn control_holds(&self, repo: &Repo, id: &str, old: Option<&String>, new: &str) -> bool {
        let Some((controls, _)) = read_controls(repo, id, new) else { return false };
        let Some(old) = old else { return true };
        let (Ok(old), Ok(new)) = (repo.tree(old), repo.tree(new)) else { return false };
        controls.len() >= old.len() && old.iter().all(|(path, file)| new.get(path) == Some(file))
    }

    fn device_holds(&self, repo: &Repo, id: &str, device: &str, old: Option<&String>, new: &str) -> bool {
        let Some(hello) = read_hello(repo, id, device, new) else { return false };
        let cache = self.cache();
        let Some(cached) = cache.get(id) else { return false };
        if !cached.controls.iter().any(|c| c.member(&hello.cert.who).is_some()) {
            return false;
        }
        let (Some(_), Some(before)) = (old, cached.devices.get(device)) else { return true };
        if before.hello.cert.who != hello.cert.who || hello.n < before.hello.n {
            return false;
        }
        let Ok(tree) = repo.tree(new) else { return false };
        let now = self.hour();
        before.letters.iter().all(|(seq, read)| {
            tree.get(&letter_path(*seq)) == Some(&read.file) || !cached.lives(read.letter.epoch, read.letter.hour, now)
        })
    }

    /// Requests of invited accounts. The keys count only if GitHub says that the account itself pushed them.
    fn arrivals(&self, slug: &str, state: &State, repo: &Repo, remote: &Remote) -> Result<Vec<Arrival>> {
        let mut all = Vec::new();
        for (name, commit) in &remote.branches {
            let Some((id, device)) = parts(name).and_then(|(id, rest)| Some((id, rest.strip_prefix("j-")?))) else { continue };
            if !state.chats.iter().any(|c| c.id == id && c.repo == slug && c.standing == Standing::In) || repo.fetched(name).as_ref() != Some(commit) {
                continue;
            }
            let (invited, entries) = {
                let cache = self.cache();
                let cached = cache.get(id);
                if !self.owns(state, cached) {
                    continue;
                }
                let now = cached.and_then(Cached::now).unwrap();
                (now.invites.clone(), now.n as usize + 1)
            };
            let refuse = || self.refused.lock().unwrap().insert((name.clone(), commit.clone(), entries));
            let join = repo.tree(commit).ok().and_then(|tree| Signed::read(&repo.read_one(&tree, "join.json")?)).and_then(|signed| {
                let join: Join = signed.open(wire::JOIN)?;
                let fits = signed.by.id() == device && join.cert.device == signed.by && join.cert.holds() && join.chat == id;
                fits.then_some(join)
            });
            let Some(join) = join.filter(|j| invited.iter().any(|i| i.eq_ignore_ascii_case(&j.login))) else {
                refuse();
                continue;
            };
            let pushers = self.hub.pushers(slug, name, Some(commit))?;
            if pushers.is_empty() {
                // GitHub's list can be a moment late.
                continue;
            }
            if pushers.iter().any(|p| p.eq_ignore_ascii_case(&join.login)) {
                all.push(Arrival { chat: id.to_owned(), join, branch: name.clone(), commit: commit.clone() });
            } else {
                refuse();
            }
        }
        Ok(all)
    }

    /// Chats of this repository that this account may join, once GitHub says that an owner really wrote it.
    pub(super) fn invited(&self, slug: &str, state: &State, repo: &Repo, remote: &Remote) -> Result<Vec<Invited>> {
        let mut all = Vec::new();
        for (name, commit) in &remote.branches {
            let Some((id, "control")) = parts(name) else { continue };
            if state.chats.iter().any(|c| c.id == id && c.standing != Standing::Out) || state.login.is_empty() {
                continue;
            }
            let Some((controls, _)) = read_controls(repo, id, commit) else { continue };
            let last = controls.last().unwrap();
            if !last.invites(&state.login) || state.declined.iter().any(|d| d == id) {
                continue;
            }
            if let Some(known) = state.invitations.iter().find(|i| i.chat == id && i.repo == slug) {
                all.push(known.clone());
                continue;
            }
            let pushers = self.hub.pushers(slug, name, Some(commit))?;
            if let Some(owner) = last.members.iter().find(|m| m.owner && pushers.iter().any(|p| p.eq_ignore_ascii_case(&m.login))) {
                all.push(Invited { id: 0, repo: slug.to_owned(), chat: id.to_owned(), by: owner.login.clone() });
            }
        }
        Ok(all)
    }

    /// Asks GitHub who invited this account and where its chats are, and answers whether that changed. Kept in memory: on
    /// a computer that has no chats yet, nothing is saved and no password is asked for.
    pub fn invitations(&self) -> Result<bool> {
        let login = self.hub.login()?;
        let mut found: Vec<Invited> = self.hub.invitations()?.into_iter().map(|i| Invited { id: i.id, repo: i.repo, chat: String::new(), by: i.by }).collect();
        if self.store.stamp().is_some() {
            // Another account may be signed in now.
            self.store.with(|state| {
                state.login = login.clone();
                Ok(())
            })?;
        }
        let state = State { login, ..self.store.read()? };
        let mut around = self.around(&state)?;
        if state.turned_down {
            around.elsewhere.clear();
        }
        found.extend(around.invited);
        // With the keychain it goes by itself. Otherwise the card asks for the password.
        let tried = !around.elsewhere.is_empty() && *self.elsewhere.lock().unwrap() == around.elsewhere;
        let left = if tried || self.ask_for(&around.elsewhere).is_err() { around.elsewhere } else { BTreeSet::new() };
        let left_before = std::mem::replace(&mut *self.elsewhere.lock().unwrap(), left.clone());
        let found_before = std::mem::replace(&mut *self.found.lock().unwrap(), found.clone());
        Ok(found_before != found || left_before != left)
    }

    /// The person wants the chats of their other computers now.
    pub fn fetch_mine(&self) -> Result<()> {
        let state = self.store.read()?;
        let slugs = if state.turned_down { self.around(&state)?.elsewhere } else { self.elsewhere.lock().unwrap().clone() };
        self.store.with(|state| {
            state.turned_down = false;
            Ok(())
        })?;
        self.ask_for(&slugs)?;
        self.elsewhere.lock().unwrap().clear();
        Ok(())
    }

    /// Accepts an invitation, or not.
    pub fn answer(&self, it: &Invited, accept: bool) -> Result<()> {
        if accept {
            self.identity()?;
        }
        if it.id > 0 {
            self.hub.answer(it.id, accept)?;
        }
        if !accept && it.id > 0 {
            self.found.lock().unwrap().retain(|i| i != it);
            return Ok(());
        }
        self.store.with(|state| {
            state.invitations.retain(|i| i != it);
            self.found.lock().unwrap().retain(|i| i != it);
            if !accept {
                state.declined.push(it.chat.clone());
            } else if it.id > 0 {
                state.repos.entry(it.repo.clone()).or_default().join = true;
            } else {
                self.begin_joining(state, it)?;
            }
            Ok(())
        })?;
        if accept { self.sync(&it.repo) } else { Ok(()) }
    }

    /// Leaves a chat. Its keys go at once, except those that the owner needs to hand it over.
    pub fn leave(&self, id: &str) -> Result<()> {
        let state = self.store.read()?;
        let slug = state.chats.iter().find(|c| c.id == id).ok_or("This chat is no longer here.")?.repo.clone();
        self.refresh(&slug, &state)?;
        let owner = self.owns(&state, self.cache().get(id));
        self.store.with(|state| {
            let chat = state.chat(id)?;
            if !owner {
                chat.keys.clear();
                chat.inboxes.clear();
            }
            chat.waiting.clear();
            chat.changes.clear();
            state.left.retain(|l| l != id);
            state.left.push(id.to_owned());
            let chat = state.chat(id)?;
            match chat.standing {
                Standing::In => chat.standing = Standing::Leaving,
                _ => state.chats.retain(|c| c.id != id),
            }
            Ok(())
        })?;
        self.cache().remove(id);
        self.sync(&slug)
    }

    fn culprits(&self, slug: &str, damage: &[Damage]) -> Vec<(String, String)> {
        let mut who: BTreeMap<String, String> = BTreeMap::new();
        for it in damage.iter().take(4) {
            if !who.contains_key(&it.chat) {
                // Ours is the newest by now, so the one before it.
                let pushers = self.hub.pushers(slug, &it.branch, None).unwrap_or_default();
                who.insert(it.chat.clone(), pushers.get(1).or(pushers.first()).cloned().unwrap_or_default());
            }
        }
        who.into_iter().collect()
    }

    /// What the entries of the chats change for this computer: let in, taken out, new keys, and keys whose time is over.
    fn follow(&self, slug: &str, state: &mut State, invited: &[Invited]) -> Result<()> {
        state.invitations.retain(|i| i.repo != slug);
        let join = state.repos.get(slug).is_some_and(|r| r.join);
        for it in invited {
            if !join {
                state.invitations.push(it.clone());
                continue;
            }
            state.repos.get_mut(slug).unwrap().join = false;
            self.begin_joining(state, it)?;
        }
        let (Some(person), Some(device)) = (state.person.clone(), state.device.clone()) else { return Ok(()) };
        let (me, device) = (person.signs_as(), device.signs_as());
        let now = self.hour();
        let seconds = self.now() / 1000;
        let mut newest = state.profile.clone();
        let mut cache = self.cache();
        for chat in state.chats.iter_mut().filter(|c| c.repo == slug && c.standing != Standing::Leaving) {
            let Some(cached) = cache.get_mut(&chat.id) else { continue };
            let Some(last) = cached.now() else { continue };
            if last.member(&me).is_none() {
                let waits = chat.standing == Standing::Joining && last.invites(&state.login);
                if !waits {
                    chat.standing = Standing::Out;
                    chat.keys.clear();
                    chat.inboxes.clear();
                    chat.waiting.clear();
                    chat.changes.clear();
                }
                continue;
            }
            if chat.standing != Standing::In {
                chat.standing = Standing::In;
                chat.introduce = true;
            }
            for control in &cached.controls {
                if chat.keys.contains_key(&control.epoch) || oldest(&cached.controls, control.epoch, now).1 {
                    continue;
                }
                let Some(wrap) = control.wraps.get(&device.id()) else { continue };
                let keys = chat.inboxes.iter().filter(|i| i.key.receives_as() == wrap.to).find_map(|i| Keys::unwrap(wrap, &chat.id, control.epoch, &i.key));
                if let Some(keys) = keys {
                    chat.keys.insert(control.epoch, keys);
                    chat.introduce = true;
                    // The one that was used is not used again.
                    if chat.inboxes.last().is_some_and(|i| i.key.receives_as() == wrap.to) {
                        chat.inboxes.push(Inbox { key: Secret::new()?, replaced: None });
                    }
                }
            }
            expire(chat, &cached.controls, now);
            chat.inboxes.retain(|i| i.replaced.is_none_or(|at| at + GRACE > seconds));
            cached.open(chat, now);
            if let Some(theirs) = cached.profile(&me)
                && newest.as_ref().is_some_and(|p| p.at < theirs.at)
            {
                // Changed on another computer of this person.
                newest = newest.map(|p| Profile { computer: p.computer, online: p.online, ..theirs.clone() });
            }
            // What arrived although the answer got lost.
            if let Some(own) = cached.devices.get(&device.id()) {
                let there: HashSet<&str> = own.letters.values().filter_map(|r| Some(r.body.as_ref()?.id.as_str())).collect();
                chat.waiting.retain(|w| !there.contains(w.body.id.as_str()));
            }
        }
        if newest != state.profile {
            state.profile = newest;
            state.chats.iter_mut().for_each(|c| c.introduce = true);
        }
        Ok(())
    }

    pub fn begin_joining(&self, state: &mut State, it: &Invited) -> Result<()> {
        state.invitations.retain(|i| i.chat != it.chat || i.repo != it.repo);
        state.chats.retain(|c| c.id != it.chat);
        state.left.retain(|id| *id != it.chat);
        let inboxes = vec![Inbox { key: Secret::new()?, replaced: None }];
        state.chats.push(Chat { id: it.chat.clone(), repo: it.repo.clone(), by: it.by.clone(), inboxes, ..Chat::default() });
        Ok(())
    }

    /// Deletes the keys whose messages nobody may read anymore. Needs no network.
    pub fn expire(&self) -> Result<()> {
        let state = self.store.read()?;
        let slugs: BTreeSet<&String> = state.chats.iter().map(|c| &c.repo).collect();
        for slug in slugs {
            self.refresh(slug, &state)?;
        }
        let now = self.hour();
        self.store.with(|state| {
            let mut cache = self.cache();
            for chat in &mut state.chats {
                if let Some(cached) = cache.get_mut(&chat.id) {
                    expire(chat, &cached.controls, now);
                    cached.open(chat, now);
                }
            }
            Ok(())
        })
    }

    #[allow(clippy::too_many_arguments)]
    fn plan(
        &self,
        slug: &str,
        state: &mut State,
        repo: &Repo,
        remote: &Remote,
        seen: &BTreeMap<String, String>,
        arrivals: &[Arrival],
        damage: &[Damage],
    ) -> Result<Vec<Plan>> {
        let now = self.now();
        let mut plans: Vec<Plan> = damage
            .iter()
            .map(|d| Plan {
                push: Push { branch: d.branch.clone(), commit: Some(d.ours.clone()), expect: d.theirs.clone() },
                after: After::Nothing,
                kind: Kind::Now,
            })
            .collect();
        if let Some(push) = self.clean(slug, state, repo, remote)? {
            plans.push(Plan { push, after: After::Nothing, kind: Kind::Now });
        }
        let known = state.repos.entry(slug.to_owned()).or_default().clone();
        let (Some(person), Some(device), Some(profile)) = (state.person.clone(), state.device.clone(), state.profile.clone()) else { return Ok(plans) };
        let mut cache = self.cache();
        let mut left = Vec::new();
        for chat in state.chats.iter().filter(|c| c.repo == slug && c.standing != Standing::Out) {
            let cached = cache.entry(chat.id.clone()).or_default();
            let me = Me { person: &person, device: &device, login: &state.login, profile: &profile };
            // A damaged branch goes back first.
            let intact = |name: &str| !damage.iter().any(|d| d.branch == name);
            if chat.standing == Standing::Joining {
                plans.extend(self.ask(chat, &me, repo, remote)?);
                continue;
            }
            let control = branch(&chat.id, "control");
            if self.owns(state, Some(cached)) && intact(&control) {
                let more = self.control(chat, cached, &me, repo, seen, arrivals)?;
                let changes = !more.is_empty();
                plans.extend(more);
                if changes {
                    continue;
                }
            }
            if intact(&branch(&chat.id, &format!("d-{}", device.signs_as().id()))) {
                let own = self.own(chat, cached, &me, repo, seen)?;
                if own.is_none() && chat.standing == Standing::Leaving {
                    left.push(chat.id.clone());
                }
                plans.extend(own);
            }
        }
        state.chats.retain(|c| !left.contains(&c.id));

        let used = known.pushes.iter().filter(|at| **at + PER > now).count();
        // GitHub recommends the limit and does not enforce it, so what somebody waits for goes in any case.
        let urgent = plans.iter().any(|p| p.kind == Kind::Now);
        if !urgent && allowed(&known, now) > now {
            plans.clear();
        }
        if !plans.is_empty() || used < CROWDED {
            for chat in state.chats.iter().filter(|c| c.repo == slug && c.standing == Standing::In) {
                let Some(cached) = cache.get(&chat.id) else { continue };
                plans.extend(self.here(chat, cached, &device, &profile, &known, repo, seen, now)?);
            }
        }
        Ok(plans)
    }

    /// Asks to be let in: the public keys of this computer, on a branch of their own.
    fn ask(&self, chat: &Chat, me: &Me, repo: &Repo, remote: &Remote) -> Result<Option<Plan>> {
        let device = me.device.signs_as();
        let name = branch(&chat.id, &format!("j-{}", device.id()));
        let to = chat.inboxes.last().ok_or("No key to receive with")?.key.receives_as();
        if let Some(there) = remote.branches.get(&name) {
            // One from an earlier try has a key that is gone.
            let same = repo.seen()?.get(&name) == Some(there);
            if same {
                return Ok(None);
            }
        }
        let join = Join { chat: chat.id.clone(), cert: Cert::new(me.person, &device), login: me.login.to_owned(), to };
        let commit = single(repo, "join.json", &Signed::new(wire::JOIN, &join, me.device)?)?;
        let push = Push { branch: name.clone(), commit: Some(commit), expect: remote.branches.get(&name).cloned() };
        Ok(Some(Plan { push, after: After::Join, kind: Kind::Now }))
    }

    /// The next entry of a chat, when its owner has something to change.
    fn control(&self, chat: &Chat, cached: &Cached, me: &Me, repo: &Repo, seen: &BTreeMap<String, String>, arrivals: &[Arrival]) -> Result<Vec<Plan>> {
        let last = cached.now().unwrap();
        let mine = me.person.signs_as();
        let arrivals: Vec<&Arrival> = arrivals.iter().filter(|a| a.chat == chat.id).collect();
        let mut next = last.clone();
        let mut renew = false;
        // Where each computer receives the next key.
        let mut to: BTreeMap<String, (Public, Public)> = cached.devices.iter().filter(|(_, d)| !d.hello.gone).map(|(id, d)| (id.clone(), (d.hello.cert.who, d.hello.to))).collect();
        let own = me.device.signs_as();
        if let Some(inbox) = chat.inboxes.last() {
            to.insert(own.id(), (mine, inbox.key.receives_as()));
        }

        for change in &chat.changes {
            match change {
                Change::Invite(login) if !next.invites(login) => next.invites.push(login.clone()),
                Change::Invite(_) => {}
                Change::Uninvite(login) => next.invites.retain(|i| !i.eq_ignore_ascii_case(login)),
                Change::Remove(id) => {
                    let before = next.members.len();
                    next.members.retain(|m| m.who.id() != *id || m.who == mine);
                    renew |= next.members.len() != before;
                }
                Change::Days(days) => {
                    renew |= next.days != *days;
                    next.days = *days;
                }
            }
        }
        for it in &arrivals {
            let join = &it.join;
            if !next.invites(&join.login) {
                continue;
            }
            next.invites.retain(|i| !i.eq_ignore_ascii_case(&join.login));
            next.members.retain(|m| m.who != join.cert.who && !m.login.eq_ignore_ascii_case(&join.login));
            next.members.push(Member { who: join.cert.who, login: join.login.clone(), owner: false, devices: vec![join.cert.device] });
            to.insert(join.cert.device.id(), (join.cert.who, join.to));
            renew = true;
        }
        // Those who said that they left, unless they were let in again since.
        for device in cached.devices.values().filter(|d| d.hello.gone) {
            let who = device.hello.cert.who;
            let since = cached.controls.iter().rposition(|c| c.member(&who).is_none()).map_or(0, |n| n + 1);
            let since = cached.controls.get(since).map_or(u32::MAX, |c| c.epoch);
            if who != mine && device.hello.epoch >= since && !arrivals.iter().any(|a| a.join.cert.who == who) {
                let before = next.members.len();
                next.members.retain(|m| m.who != who);
                renew |= next.members.len() != before;
            }
        }
        for member in &mut next.members {
            for device in cached.devices.values().filter(|d| d.hello.cert.who == member.who && !d.hello.gone) {
                if !member.devices.contains(&device.hello.cert.device) {
                    member.devices.push(device.hello.cert.device);
                }
            }
        }
        let leaving = chat.standing == Standing::Leaving;
        if leaving {
            next.members.retain(|m| m.who != mine);
            renew = !next.members.is_empty();
        }

        next.wraps.clear();
        let Some(keys) = chat.keys.get(&last.epoch) else { return Ok(Vec::new()) };
        if renew {
            let keys = Keys::new(self.hour().max(last.hour))?;
            next.epoch += 1;
            next.hour = keys.hourly.hour;
            next.name = keys.steady.seal(name_about(&chat.id).as_bytes(), cached.name.as_bytes())?;
            for (id, (who, to)) in &to {
                if next.member(who).is_some() {
                    next.wraps.insert(id.clone(), keys.wrap(&chat.id, next.epoch, to)?);
                }
            }
        } else {
            // A computer that came without the key, such as one that was added with a file.
            for (id, device) in &cached.devices {
                let hello = &device.hello;
                let sent = cached.controls.iter().any(|c| c.epoch == last.epoch && c.wraps.get(id).is_some_and(|w| w.to == hello.to));
                if hello.epoch < last.epoch && !hello.gone && !sent && last.member(&hello.cert.who).is_some() {
                    let current = Keys { hourly: keys.hourly.at(self.hour().max(keys.hourly.hour)).unwrap(), steady: keys.steady.clone() };
                    next.wraps.insert(id.clone(), current.wrap(&chat.id, last.epoch, &hello.to)?);
                }
            }
        }
        let same = next.members.iter().map(|m| &m.who).eq(last.members.iter().map(|m| &m.who)) && next.invites == last.invites;
        if same && !renew && next.wraps.is_empty() && !leaving {
            return Ok(if chat.changes.is_empty() { Vec::new() } else { self.nothing(chat, seen) });
        }

        next.n += 1;
        next.prev = cached.last_hash.clone();
        next.time = self.now() / 1000;
        next.cert = Cert::new(me.person, &own);
        let name = branch(&chat.id, "control");
        let tip = seen.get(&name).ok_or("The chat is not here yet")?;
        let mut tree = repo.tree(tip)?;
        tree.insert(format!("{}.json", next.n), repo.write(&Signed::new(wire::CONTROL, &next, me.device)?.bytes())?);
        let commit = repo.commit(&tree, Some(tip))?;
        let push = Push { branch: name, commit: Some(commit), expect: Some(tip.clone()) };
        let mut plans = vec![Plan { push, after: After::Control { chat: chat.id.clone(), changes: chat.changes.len() }, kind: Kind::Now }];
        // Their requests are answered.
        plans.extend(arrivals.iter().map(|a| Plan {
            push: Push { branch: a.branch.clone(), commit: None, expect: Some(a.commit.clone()) },
            after: After::Nothing,
            kind: Kind::Now,
        }));
        Ok(plans)
    }

    /// The changes were made already, as by another computer of the owner: a push of what is there clears them.
    fn nothing(&self, chat: &Chat, seen: &BTreeMap<String, String>) -> Vec<Plan> {
        let name = branch(&chat.id, "control");
        let tip = seen.get(&name).cloned();
        vec![Plan { push: Push { branch: name, commit: tip.clone(), expect: tip }, after: After::Control { chat: chat.id.clone(), changes: chat.changes.len() }, kind: Kind::Now }]
    }

    /// This computer's own branch: how it introduces itself, and its messages.
    fn own(&self, chat: &Chat, cached: &Cached, me: &Me, repo: &Repo, seen: &BTreeMap<String, String>) -> Result<Option<Plan>> {
        // Not here yet, such as on a computer that was just added.
        let Some(last) = cached.now() else { return Ok(None) };
        let device = me.device.signs_as();
        let name = branch(&chat.id, &format!("d-{}", device.id()));
        let tip = seen.get(&name);
        let own = cached.devices.get(&device.id());
        let leaving = chat.standing == Standing::Leaving;
        if leaving && tip.is_none() {
            return Ok(None);
        }
        let keys = chat.keys.get(&last.epoch);
        let introduce = leaving || tip.is_none() || chat.introduce;
        let send = !chat.waiting.is_empty() && keys.is_some() && !leaving;
        let hour = self.hour();
        // Two hours more than the others count, whose clocks may differ. The last one stays, for its number.
        let mut old: Vec<u64> = own.map(|d| d.letters.iter().filter(|(_, r)| !cached.lives(r.letter.epoch, r.letter.hour + 2, hour)).map(|(seq, _)| *seq).collect()).unwrap_or_default();
        let end = own.and_then(|d| d.last()).map(|(seq, _)| *seq);
        old.retain(|seq| Some(*seq) != end);
        // Not worth a push of its own more than once a day.
        let stale = own.is_some_and(|d| old.iter().any(|seq| !cached.lives(d.letters[seq].letter.epoch, d.letters[seq].letter.hour + 26, hour)));
        if !introduce && !send && !stale {
            return Ok(None);
        }

        let mut tree = tip.map(|tip| repo.tree(tip)).transpose()?.unwrap_or_default();
        tree.retain(|path, _| letter_at(path).is_none_or(|seq| !old.contains(&seq)));
        let mut hello_n = None;
        if introduce {
            let n = self.now().max(chat.hello + 1).max(own.map_or(0, |d| d.hello.n + 1));
            let to = chat.inboxes.last().map_or(device, |i| i.key.receives_as());
            let mut hello = Hello { chat: chat.id.clone(), cert: Cert::new(me.person, &device), n, to, epoch: if keys.is_some() || leaving { last.epoch } else { 0 }, profile: None, gone: leaving };
            if let Some(keys) = keys {
                let profile = serde_json::to_vec(me.profile).map_err(|e| e.to_string())?;
                hello.profile = Some(keys.steady.seal(profile_about(&chat.id, &hello).as_bytes(), &profile)?);
            }
            tree.insert("hello.json".into(), repo.write(&Signed::new(wire::HELLO, &hello, me.device)?.bytes())?);
            hello_n = Some(n);
        }
        let mut sent = Vec::new();
        if let Some(keys) = keys.filter(|_| send) {
            let (mut seq, mut prev) = own.and_then(|d| d.last()).map(|(seq, r)| (*seq, r.hash.clone())).unwrap_or_default();
            let others: BTreeMap<String, u64> =
                cached.devices.iter().filter(|(id, _)| **id != device.id()).filter_map(|(id, d)| Some((id.clone(), *d.last()?.0))).collect();
            let key = keys.hourly.at(hour.max(keys.hourly.hour)).unwrap();
            for waiting in &chat.waiting {
                seq += 1;
                let body = wire::Body { seen: others.clone(), ..waiting.body.clone() };
                let letter = Letter::seal(&chat.id, seq, &prev, last.epoch, &key, &device, &body)?;
                let bytes = Signed::new(wire::LETTER, &letter, me.device)?.bytes();
                prev = wire::file_hash(&bytes);
                tree.insert(letter_path(seq), repo.write(&bytes)?);
                sent.push(waiting.body.id.clone());
            }
        }
        // Without its old commits when something went, so that they do not stay in the branch.
        let commit = repo.commit(&tree, tip.map(String::as_str).filter(|_| old.is_empty()))?;
        let push = Push { branch: name, commit: Some(commit), expect: tip.cloned() };
        let kind = if introduce { Kind::Now } else { Kind::Letters };
        Ok(Some(Plan { push, after: After::Own { chat: chat.id.clone(), hello: hello_n, sent }, kind }))
    }

    #[allow(clippy::too_many_arguments)]
    fn here(&self, chat: &Chat, cached: &Cached, device: &Secret, profile: &Profile, known: &RepoState, repo: &Repo, seen: &BTreeMap<String, String>, now: u64) -> Result<Option<Plan>> {
        let Some(last) = cached.now() else { return Ok(None) };
        let every = HERE_EVERY * (cached.devices.len() as u64).div_ceil(10).max(1);
        let due = if profile.online { known.here + every <= now } else { known.here > 0 };
        // Nobody to tell.
        if !due || !others(last, &chat_person(cached, device)) {
            return Ok(None);
        }
        let Some(keys) = chat.keys.get(&last.epoch) else { return Ok(None) };
        self.mark(chat, keys, last.epoch, device, profile.online, every, repo, seen, now).map(Some)
    }

    #[allow(clippy::too_many_arguments)]
    fn mark(&self, chat: &Chat, keys: &Keys, epoch: u32, device: &Secret, on: bool, every: u64, repo: &Repo, seen: &BTreeMap<String, String>, now: u64) -> Result<Plan> {
        let id = device.signs_as().id();
        let text = serde_json::to_vec(&Presence { time: now / 1000, on, every: every / 1000 }).map_err(|e| e.to_string())?;
        let here = Here { chat: chat.id.clone(), epoch, sealed: keys.steady.seal(here_about(&chat.id, &id, epoch).as_bytes(), &text)? };
        let commit = single(repo, "here.json", &Signed::new(wire::HERE, &here, device)?)?;
        let name = branch(&chat.id, &format!("p-{id}"));
        let expect = seen.get(&name).cloned();
        Ok(Plan { push: Push { branch: name, commit: Some(commit), expect }, after: After::Here { on }, kind: Kind::Here })
    }

    /// Tells the others that this computer is off, without waiting: the app is closing.
    pub fn goodbye(&self) -> Result<()> {
        let state = self.store.read()?;
        let Some(device) = &state.device else { return Ok(()) };
        for (slug, known) in state.repos.iter().filter(|(_, r)| r.here > 0) {
            let repo = self.repo(slug)?;
            let seen = repo.seen()?;
            let cache = self.cache();
            let mut pushes = Vec::new();
            for chat in state.chats.iter().filter(|c| c.repo == *slug && c.standing == Standing::In) {
                let Some(epoch) = cache.get(&chat.id).and_then(Cached::now).map(|c| c.epoch) else { continue };
                let Some(keys) = chat.keys.get(&epoch) else { continue };
                pushes.push(self.mark(chat, keys, epoch, device, false, HERE_EVERY, &repo, &seen, self.now().max(known.here + 1))?.push);
            }
            if !pushes.is_empty() {
                for push in &pushes {
                    repo.see(&push.branch, push.commit.as_deref())?;
                }
                repo.push_and_go(&pushes);
            }
        }
        self.store.with(|state| {
            state.repos.values_mut().for_each(|r| r.here = 0);
            Ok(())
        })
    }

    /// Keeps the default branch empty except for the README. Only its administrator's Brisa does.
    fn clean(&self, slug: &str, state: &mut State, repo: &Repo, remote: &Remote) -> Result<Option<Push>> {
        let known = state.repos.entry(slug.to_owned()).or_default();
        let Some((name, commit)) = remote.head.as_ref().filter(|h| !h.starts_with("c/")).and_then(|h| Some((h, remote.branches.get(h)?))) else { return Ok(None) };
        // Only one that was clean before: never a repository that has something of its own.
        if !known.admin || known.clean.is_empty() || known.clean == *commit {
            return Ok(None);
        }
        repo.fetch(std::slice::from_ref(name))?;
        if self.is_clean(repo, commit)? {
            known.clean = commit.clone();
            return Ok(None);
        }
        let new = repo.commit(&readme(repo)?, Some(commit))?;
        Ok(Some(Push { branch: name.clone(), commit: Some(new), expect: Some(commit.clone()) }))
    }

    fn is_clean(&self, repo: &Repo, commit: &str) -> Result<bool> {
        Ok(repo.tree(commit)? == readme(repo)?)
    }

    /// Whether chats can live in a repository: private, one's own, and with nothing in it. Writes its README with `prepare`.
    pub fn suits(&self, slug: &str, prepare: bool) -> Result<()> {
        if !super::hub::is_repo(slug) {
            return Err("This is not a repository of GitHub.".into());
        }
        let info = self.hub.info(slug)?;
        if !info.private {
            return Err("This repository is public. Pick a private one.".into());
        }
        if !info.admin {
            return Err("Only its administrator can invite people. Pick one of yours.".into());
        }
        let _alone = self.store.alone(&repo_key(slug))?;
        let repo = self.repo(slug)?;
        let remote = repo.remote()?;
        let head = remote.head.filter(|h| remote.branches.contains_key(h));
        let foreign = remote.branches.keys().any(|b| Some(b) != head.as_ref() && parts(b).is_none() && !b.starts_with("link/"));
        let mut clean = String::new();
        if let Some(head) = &head {
            repo.fetch(std::slice::from_ref(head))?;
            let commit = &remote.branches[head];
            let tree = repo.tree(commit)?;
            // A README that GitHub made has the name and the description, and nothing to miss.
            let small = || repo.read_one(&tree, README).is_some_and(|text| text.len() < 300);
            if self.is_clean(&repo, commit)? {
                clean = commit.clone();
            } else if !(tree.is_empty() || tree.len() == 1 && small()) {
                return Err("This repository has files. Pick an empty one.".into());
            }
        }
        if foreign {
            return Err("This repository has other branches. Pick an empty one.".into());
        }
        if !prepare {
            return Ok(());
        }
        if clean.is_empty() {
            let name = head.unwrap_or_else(|| "main".into());
            let expect = remote.branches.get(&name).cloned();
            let commit = repo.commit(&readme(&repo)?, expect.as_deref())?;
            if repo.push(&[Push { branch: name, commit: Some(commit.clone()), expect }])? != [true] {
                return Err("GitHub did not take the README of the repository.".into());
            }
            clean = commit;
        }
        self.store.with(|state| {
            let known = state.repos.entry(slug.to_owned()).or_default();
            (known.admin, known.clean) = (true, clean);
            Ok(())
        })
    }

    /// Begins a chat and answers its id.
    pub fn create(&self, name: &str, repo: Option<&str>, days: u32) -> Result<String> {
        self.identity()?;
        let slug = match repo {
            Some(repo) => {
                self.suits(repo, true)?;
                self.hub.describe(repo)?;
                repo.to_owned()
            }
            None => {
                let made = self.hub.create()?;
                self.suits(&made, true)?;
                made
            }
        };
        let state = self.store.read()?;
        let (person, device) = (state.person.as_ref().unwrap(), state.device.as_ref().unwrap());
        let inbox = Inbox { key: Secret::new()?, replaced: None };
        let salt = super::crypto::Blob(random::<16>()?.to_vec());
        let (founder, me) = (person.signs_as(), device.signs_as());
        let id = Control::chat_id(&founder, &salt);
        let keys = Keys::new(self.hour())?;
        let control = Control {
            v: 1,
            chat: id.clone(),
            salt,
            founder,
            n: 0,
            prev: String::new(),
            cert: Cert::new(person, &me),
            time: self.now() / 1000,
            epoch: 1,
            hour: keys.hourly.hour,
            days,
            members: vec![Member { who: founder, login: state.login.clone(), owner: true, devices: vec![me] }],
            invites: Vec::new(),
            wraps: BTreeMap::from([(me.id(), keys.wrap(&id, 1, &inbox.key.receives_as())?)]),
            name: keys.steady.seal(name_about(&id).as_bytes(), name.as_bytes())?,
        };
        // The key to receive with is saved first: without it, nobody could open the chat.
        let chat = Chat { id: id.clone(), repo: slug.clone(), standing: Standing::In, inboxes: vec![inbox], ..Chat::default() };
        self.store.with(|state| {
            state.chats.push(chat);
            Ok(())
        })?;
        let made = (|| {
            let _alone = self.store.alone(&repo_key(&slug))?;
            let repo = self.repo(&slug)?;
            let commit = single(&repo, "0.json", &Signed::new(wire::CONTROL, &control, device)?)?;
            if repo.push(&[Push { branch: branch(&id, "control"), commit: Some(commit), expect: None }])? != [true] {
                return Err("GitHub did not take the new chat.".into());
            }
            Ok(())
        })();
        if let Err(e) = made {
            self.store.with(|state| {
                state.chats.retain(|c| c.id != id);
                Ok(())
            })?;
            return Err(e);
        }
        self.sync(&slug)?;
        Ok(id)
    }

    /// Puts a message in line. The next round sends it.
    pub fn write(&self, chat: &str, body: wire::Body) -> Result<()> {
        let body = wire::Body { id: hex(&random::<8>()?), time: self.now() / 1000, ..body };
        self.store.with(|state| {
            let chat = state.chat(chat)?;
            if chat.standing != Standing::In {
                return Err("You are not in this chat.".into());
            }
            chat.waiting.push(Waiting { body, failed: false });
            Ok(())
        })
    }

    /// Takes the access to the repository from an account that is in none of its chats anymore.
    pub fn close_door(&self, slug: &str, login: &str) -> Result<()> {
        let state = self.store.read()?;
        self.refresh(slug, &state)?;
        let stays = {
            let cache = self.cache();
            let chats = state.chats.iter().filter(|c| c.repo == slug);
            chats.filter_map(|c| cache.get(&c.id)?.now()).any(|c| c.invites(login) || c.members.iter().any(|m| m.login.eq_ignore_ascii_case(login)))
        };
        if stays { Ok(()) } else { Ok(self.hub.remove(slug, login)?) }
    }

    pub fn change(&self, chat: &str, change: Change) -> Result<()> {
        let slug = self.store.with(|state| {
            let chat = state.chat(chat)?;
            chat.changes.push(change.clone());
            Ok(chat.repo.clone())
        })?;
        let done = self.sync(&slug);
        if done.is_err() {
            // It was said to have failed, so it must not happen later.
            self.store.with(|state| {
                state.chat(chat)?.changes.retain(|c| *c != change);
                Ok(())
            })?;
        }
        done
    }
}

struct Me<'a> {
    person: &'a Secret,
    device: &'a Secret,
    login: &'a str,
    profile: &'a Profile,
}

fn chat_person(cached: &Cached, device: &Secret) -> Public {
    let device = device.signs_as();
    cached.devices.get(&device.id()).map_or(device, |d| d.hello.cert.who)
}

fn expire(chat: &mut Chat, controls: &[Control], now: u64) {
    let current = controls.last().map_or(0, |c| c.epoch);
    chat.keys.retain(|epoch, keys| {
        let (first, over) = oldest(controls, *epoch, now);
        keys.hourly.advance(first);
        !over || *epoch >= current
    });
}

fn single(repo: &Repo, path: &str, signed: &Signed) -> Result<String> {
    let file = repo.write(&signed.bytes())?;
    Ok(repo.commit(&Tree::from([(path.to_owned(), file)]), None)?)
}

fn readme(repo: &Repo) -> Result<Tree> {
    Ok(Tree::from([(README.to_owned(), repo.write(README_TEXT.as_bytes())?)]))
}

/// The name of this computer.
fn computer() -> String {
    let name = crate::spawn::command("hostname").output().ok().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned());
    let name = name.filter(|n| !n.is_empty()).or_else(|| std::env::var("HOSTNAME").or_else(|_| std::env::var("COMPUTERNAME")).ok());
    let name = name.unwrap_or_else(|| "My computer".into());
    name.split('.').next().unwrap_or_default().chars().take(40).collect()
}
