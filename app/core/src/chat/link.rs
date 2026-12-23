//! Another computer of the same person: by itself through GitHub, or with a file.
//!
//! A computer that finds a chat with its account in it, and does not have it, asks with a new key on `link/<id>/new`. One
//! that has the chat answers on `link/<id>/old`, sealed for that key. Both believe the other only if GitHub says that
//! this very account pushed it.
//!
//! A computer that does not have the person's key yet gets nothing before the person compared a number on both. It
//! commits to a random one, the old computer says its own, and only then the new one reveals: the six digits come from
//! both. So whoever is in between, with the GitHub account even, has one guess in a million that the person must confirm.

use super::{
    Failure,
    cache::{parts, read_controls},
    crypto::{Blob, Public, Secret, hash, hex, random, seal_to},
    engine::Engine,
    repo::{Push, Remote, Repo, Tree},
    state::{Chat, Inbox, Invited, Standing, State},
    wire::{Control, Keys, Profile, Signed, life},
};
use argon2::{Algorithm, Argon2, Params, Version};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

type Result<T> = std::result::Result<T, Failure>;

/// Seconds. An ask that old is made again if its computer still wants it, and removed otherwise.
const LONG: u64 = 30 * 86_400;
/// Milliseconds in which an answer may come at once.
const SOON: u64 = 10 * 60_000;
/// Milliseconds after which a number that nobody confirmed is replaced, since the computer that shows it may be off.
const STALE: u64 = 3_600_000;
/// Numbers that this computer shows in a day at most. Each one is a guess for who would like two to be the same.
const NUMBERS: usize = 30;
const DAY: u64 = 24 * 3_600_000;
/// Repositories to look into for chats that this computer does not have.
const MOST: usize = 10;

/// What this computer asked for in a repository. Without the person's key it asks the same in all of them, until one
/// computer answers.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Asking {
    pub id: String,
    /// Milliseconds; of the ask, or of the number once there is one.
    pub since: u64,
    key: Secret,
    nonce: Secret,
    /// The chats it wants.
    chats: BTreeSet<String>,
    /// It has the key of the person, so there is no number.
    known: bool,
    /// The only computer that it listens to from then on, and what both show.
    old: Option<Public>,
    pub digits: Option<String>,
    /// The commit of the last answer that it dealt with.
    seen: String,
}

/// What another computer asked this one for, while the person has not confirmed it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Asked {
    id: String,
    pub repo: String,
    pub computer: String,
    /// Milliseconds.
    pub since: u64,
    by: Public,
    to: Public,
    commit: String,
    nonce: Secret,
    pub digits: Option<String>,
    /// The person said no.
    pub refused: bool,
    /// The other computer was told so.
    told: bool,
}

/// Signed with the key of the person, or of nobody known yet.
#[derive(Serialize, Deserialize)]
struct Ask {
    id: String,
    computer: String,
    to: Public,
    chats: BTreeSet<String>,
    /// Seconds.
    time: u64,
    commit: String,
    /// Only after the other side said its own.
    nonce: Option<Secret>,
}

#[derive(Serialize, Deserialize)]
struct Answer {
    id: String,
    #[serde(flatten)]
    says: Says,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Says {
    Nonce(Secret),
    Keys(Blob),
    No(bool),
}

#[derive(Serialize, Deserialize)]
struct Bundle {
    person: Secret,
    profile: Profile,
    chats: Vec<Carried>,
}

#[derive(Serialize, Deserialize)]
struct Carried {
    id: String,
    repo: String,
    keys: BTreeMap<u32, Keys>,
}

const ASK: &str = "link ask";
const ANSWER: &str = "link answer";

fn committed(id: &str, nonce: &Secret, by: &Public, to: &Public) -> String {
    hex(&hash("link", &[id.as_bytes(), nonce.bytes(), &by.0, &to.0]))
}

/// `new` is its nonce, its signing key and the key that the chats are sealed for.
fn digits(id: &str, new: (&Secret, &Public, &Public), old: (&Secret, &Public)) -> String {
    let all = hash("digits", &[id.as_bytes(), new.0.bytes(), &new.1.0, &new.2.0, old.0.bytes(), &old.1.0]);
    let number = u64::from_be_bytes(all[..8].try_into().unwrap()) % 1_000_000;
    format!("{:03} {:03}", number / 1000, number % 1000)
}

/// Its branches go at the next round of the repository.
fn give_up(state: &mut State, slug: &str) {
    if let Some(own) = state.asking.remove(slug) {
        state.withdrawn.push((slug.to_owned(), own.id));
    }
}

/// All asks that were made without the key of the person, but for the one in `except`.
fn give_up_unknown(state: &mut State, except: &str) {
    let slugs: Vec<String> = state.asking.iter().filter(|(slug, a)| !a.known && *slug != except).map(|(slug, _)| slug.clone()).collect();
    slugs.iter().for_each(|slug| give_up(state, slug));
}

/// What is in a repository for this account and not here.
#[derive(Default)]
struct Missing {
    chats: BTreeSet<String>,
    /// This computer has the key of the person in all of them.
    known: bool,
    /// There are some that it cannot get because it began chats as somebody new.
    apart: bool,
}

fn sealed_about(id: &str) -> Vec<u8> {
    format!("chats for {id}").into_bytes()
}

fn is_mine<'a>(control: &'a Control, login: &str) -> Option<&'a Public> {
    control.members.iter().find(|m| m.login.eq_ignore_ascii_case(login)).map(|m| &m.who)
}

/// What a computer that cannot ask yet would find.
#[derive(Debug, Default, PartialEq)]
pub struct Around {
    pub invited: Vec<Invited>,
    /// Repositories with chats of this account that this computer does not have.
    pub elsewhere: BTreeSet<String>,
}

impl Engine {
    /// Looks into the repositories of this account that no chat here is from. Someone may have accepted an invitation on
    /// GitHub's page, or on another computer.
    pub fn around(&self, state: &State) -> Result<Around> {
        let mut found = Around::default();
        let busy = |slug: &String| state.chats.iter().any(|c| c.repo == *slug && c.standing != Standing::Out) || state.asking.contains_key(slug) || state.repos.get(slug).is_some_and(|r| r.join);
        for slug in self.hub.repos()?.into_iter().filter(|slug| !busy(slug)).take(MOST) {
            // Somebody else's repository that is broken must not hide the others.
            let _ = self.look_into(&slug, state, &mut found);
        }
        Ok(found)
    }

    fn look_into(&self, slug: &str, state: &State, found: &mut Around) -> Result<()> {
        let _alone = self.store.alone(&super::engine::repo_key(slug))?;
        let repo = self.repo(slug)?;
        let remote = repo.remote()?;
        let new = |(name, commit): &(&String, &String)| parts(name).is_some_and(|(_, rest)| rest == "control") && repo.fetched(name).as_ref() != Some(*commit);
        let new: Vec<String> = remote.branches.iter().filter(new).map(|(name, _)| name.clone()).collect();
        repo.fetch(&new)?;
        found.invited.extend(self.invited(slug, state, &repo, &remote)?);
        if !self.missing(state, &repo, &remote).chats.is_empty() {
            found.elsewhere.insert(slug.to_owned());
        }
        Ok(())
    }

    fn missing(&self, state: &State, repo: &Repo, remote: &Remote) -> Missing {
        let mut found = Missing { known: true, ..Missing::default() };
        if state.login.is_empty() {
            return found;
        }
        let me = state.person.as_ref().map(Secret::signs_as);
        let live = state.chats.iter().any(|c| c.standing != Standing::Out);
        for (name, commit) in &remote.branches {
            let Some((id, "control")) = parts(name) else { continue };
            let here = state.chats.iter().any(|c| c.id == id && c.standing != Standing::Out);
            if here || state.left.iter().any(|l| l == id) {
                continue;
            }
            let Some((controls, _)) = read_controls(repo, id, commit) else { continue };
            let Some(who) = is_mine(controls.last().unwrap(), &state.login) else { continue };
            let other = me != Some(*who);
            if other && state.apart {
                continue;
            }
            if other && live {
                found.apart = true;
            } else {
                found.chats.insert(id.to_owned());
                found.known &= !other;
            }
        }
        found
    }

    /// Asks the other computers for what is in these repositories.
    pub fn ask_for(&self, slugs: &BTreeSet<String>) -> Result<()> {
        if slugs.is_empty() {
            return Ok(());
        }
        self.identity()?;
        slugs.iter().try_for_each(|slug| self.sync(slug))
    }

    /// Goes on without the chats of the other computers, for when there is none left.
    pub fn go_apart(&self) -> Result<()> {
        self.identity()?;
        let slugs: Vec<String> = self.store.with(|state| {
            state.apart = true;
            state.turned_down = false;
            Ok(state.asking.keys().cloned().collect())
        })?;
        slugs.iter().try_for_each(|slug| self.sync(slug))
    }

    /// The number is the same on the other computer.
    pub fn confirm(&self) -> Result<()> {
        let slug = self.store.with(|state| {
            let asked = state.asked.take_if(|a| a.digits.is_some() && !a.refused).ok_or("The other computer is no longer asking.")?;
            state.trusted.push(asked.by);
            Ok(asked.repo)
        })?;
        self.sync(&slug)
    }

    /// It is another number, or nobody of this account asked.
    pub fn refuse(&self) -> Result<()> {
        let slug = self.store.with(|state| {
            let asked = state.asked.as_mut().ok_or("The other computer is no longer asking.")?;
            asked.refused = true;
            Ok(asked.repo.clone())
        })?;
        self.sync(&slug)
    }

    /// Its part of a round. Whether chats came.
    pub(super) fn link(&self, slug: &str, repo: &Repo, remote: &Remote) -> Result<bool> {
        if self.store.read()?.device.is_none() {
            return Ok(false);
        }
        self.answer_others(slug, repo, remote)?;
        let came = self.fetch_own(slug, repo, remote)?;
        let gone: Vec<String> = self.store.read()?.withdrawn.into_iter().filter(|(of, _)| of == slug).map(|(_, id)| id).collect();
        let branches: Vec<_> = gone.iter().flat_map(|id| [(format!("link/{id}/new"), None), (format!("link/{id}/old"), None)]).collect();
        if !gone.is_empty() && self.put(slug, repo, remote, &branches)? {
            self.store.with(|state| {
                state.withdrawn.retain(|(of, id)| of != slug || !gone.contains(id));
                Ok(())
            })?;
        }
        Ok(came)
    }

    fn answer_others(&self, slug: &str, repo: &Repo, remote: &Remote) -> Result<()> {
        let state = self.store.read()?;
        let is_id = |id: &str| id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit());
        let own = |id: &str| state.asking.values().any(|a| a.id == id) || state.withdrawn.iter().any(|(_, gone)| gone == id);
        let asks = remote.branches.keys().filter_map(|b| b.strip_prefix("link/")?.strip_suffix("/new"));
        for id in asks.filter(|id| is_id(id) && !own(id)).take(40) {
            self.answer_ask(slug, id, repo, remote)?;
        }
        // The other computer stopped, or read the answer.
        if let Some(asked) = state.asked.filter(|a| a.repo == slug && !remote.branches.contains_key(&format!("link/{}/new", a.id))) {
            self.store.with(|state| {
                match &mut state.asked {
                    Some(now) if now.id == asked.id && now.refused => now.told = true,
                    now => _ = now.take_if(|now| now.id == asked.id),
                }
                Ok(())
            })?;
            self.put(slug, repo, remote, &[(format!("link/{}/old", asked.id), None)])?;
        }
        Ok(())
    }

    fn fetch_own(&self, slug: &str, repo: &Repo, remote: &Remote) -> Result<bool> {
        let state = self.store.read()?;
        let Missing { chats: wanted, known, apart } = self.missing(&state, repo, remote);
        let mut others = self.apart.lock().unwrap();
        if apart { others.insert(slug.to_owned()) } else { others.remove(slug) };
        drop(others);
        let Some(own) = state.asking.get(slug).cloned() else {
            if wanted.is_empty() {
                return Ok(false);
            }
            let new = Asking { id: hex(&random::<16>()?), since: self.now(), key: Secret::new()?, nonce: Secret::new()?, chats: wanted, known, old: None, digits: None, seen: String::new() };
            // Kept first: without its key the answer would be lost.
            let own = self.store.with(|state| {
                if !known && (state.turned_down || state.asking.values().any(|a| a.old.is_some())) {
                    // Once the person confirmed the number of another repository, this one goes without.
                    return Ok(None);
                }
                let same = state.asking.values().find(|a| !known && !a.known).cloned();
                let own = same.map_or(new.clone(), |same| Asking { chats: new.chats, seen: String::new(), ..same });
                state.asking.insert(slug.to_owned(), own.clone());
                Ok(Some(own))
            })?;
            if let Some(own) = own {
                self.ask_others(slug, &own, repo, remote)?;
            }
            return Ok(false);
        };
        let give_up = || {
            self.store.with(|state| {
                give_up(state, slug);
                Ok(())
            })
        };
        if wanted.is_empty() || known && !own.known {
            give_up()?;
            return Ok(false);
        }
        let answer = format!("link/{}/old", own.id);
        if remote.branches.get(&answer).is_some_and(|commit| *commit != own.seen) {
            let Some(ours) = self.is_ours(slug, &answer, &state, remote)? else { return Ok(false) };
            let said = if ours { self.read_link(&answer, "answer.json", repo, remote)? } else { None };
            let said = said.and_then(|s| Some((s.open::<Answer>(ANSWER)?, s.by))).filter(|(a, _)| a.id == own.id);
            match said {
                Some((Answer { says: Says::No(_), .. }, _)) if !own.known => {
                    self.store.with(|state| {
                        state.turned_down = true;
                        give_up_unknown(state, "");
                        Ok(())
                    })?;
                    return Ok(false);
                }
                Some((Answer { says: Says::Nonce(theirs), .. }, by)) if !own.known && own.old.is_none_or(|old| old == by) => {
                    return self.show_number(slug, &own, &theirs, by, &remote.branches[&answer], repo, remote).map(|_| false);
                }
                // Nobody without the key of the person can make these, so it does not matter who was asked.
                Some((Answer { says: Says::Keys(sealed), .. }, _)) => {
                    if let Some(bundle) = self.open(&own, &wanted, &state, &sealed, repo, remote) {
                        self.take(bundle)?;
                        give_up()?;
                        return Ok(true);
                    }
                }
                _ => {}
            }
            // Too old by now, or not from this person. Without it, another one can come.
            self.put(slug, repo, remote, &[(answer, None)])?;
            return Ok(false);
        }
        if own.digits.is_some() && own.since + STALE < self.now() {
            // The next round asks again, with new secrets.
            give_up()?;
            return Ok(false);
        }
        let old = own.since + LONG / 2 * 1000 < self.now();
        if own.chats != wanted || old || !remote.branches.contains_key(&format!("link/{}/new", own.id)) {
            let own = Asking { chats: wanted, since: if old { self.now() } else { own.since }, ..own };
            let still = self.store.with(|state| {
                let there = state.asking.get_mut(slug).filter(|a| a.id == own.id);
                Ok(there.map(|a| *a = own.clone()).is_some())
            })?;
            if still {
                self.ask_others(slug, &own, repo, remote)?;
            }
        }
        Ok(false)
    }

    /// The other computer said its nonce: works out the number, and only then reveals its own.
    #[allow(clippy::too_many_arguments)]
    fn show_number(&self, slug: &str, own: &Asking, theirs: &Secret, by: Public, commit: &str, repo: &Repo, remote: &Remote) -> Result<()> {
        let now = self.now();
        let own = self.store.with(|state| {
            let me = state.person.as_ref().ok_or("There are no chats here yet.")?.signs_as();
            // Another repository may have been faster.
            let Some(it) = state.asking.get_mut(slug).filter(|a| a.id == own.id) else { return Ok(None) };
            if it.old.is_none() {
                it.digits = Some(digits(&it.id, (&it.nonce, &me, &it.key.receives_as()), (theirs, &by)));
                (it.old, it.since) = (Some(by), now);
            }
            let own = it.clone();
            give_up_unknown(state, slug);
            Ok(Some(own))
        })?;
        let Some(own) = own else { return Ok(()) };
        if self.ask_others(slug, &own, repo, remote)? {
            self.store.with(|state| {
                if let Some(it) = state.asking.get_mut(slug).filter(|a| a.id == own.id) {
                    it.seen = commit.to_owned();
                }
                Ok(())
            })?;
        }
        Ok(())
    }

    fn ask_others(&self, slug: &str, own: &Asking, repo: &Repo, remote: &Remote) -> Result<bool> {
        let state = self.store.read()?;
        let person = state.person.as_ref().ok_or("There are no chats here yet.")?;
        let computer = state.profile.as_ref().map(|p| p.computer.clone()).unwrap_or_default();
        let to = own.key.receives_as();
        let commit = committed(&own.id, &own.nonce, &person.signs_as(), &to);
        let ask = Ask { id: own.id.clone(), computer, to, chats: own.chats.clone(), time: self.now() / 1000, commit, nonce: own.old.map(|_| own.nonce.clone()) };
        let commit = repo.commit(&Tree::from([("ask.json".to_owned(), repo.write(&Signed::new(ASK, &ask, person)?.bytes())?)]), None)?;
        self.put(slug, repo, remote, &[(format!("link/{}/new", own.id), Some(commit))])
    }

    /// Gives another computer of this account the chats that it asks for and this one has, once the person allowed it.
    fn answer_ask(&self, slug: &str, id: &str, repo: &Repo, remote: &Remote) -> Result<()> {
        let state = self.store.read()?;
        let (Some(person), Some(device)) = (&state.person, &state.device) else { return Ok(()) };
        let (name, answer) = (format!("link/{id}/new"), format!("link/{id}/old"));
        let known = (name.clone(), remote.branches[&name].clone(), 0);
        let asked = state.asked.as_ref().filter(|a| a.id == id);
        let waits = |a: &Asked| a.repo != slug || a.told || a.digits.is_some() && !a.refused;
        if self.refused.lock().unwrap().contains(&known) || asked.is_some_and(waits) {
            return Ok(());
        }
        let refuse = || _ = self.refused.lock().unwrap().insert(known.clone());
        let read = self.read_link(&name, "ask.json", repo, remote)?;
        let Some((ask, by)) = read.and_then(|s| Some((s.open::<Ask>(ASK)?, s.by))).filter(|(ask, _)| ask.id == id) else {
            refuse();
            return Ok(());
        };
        let old = ask.time + LONG < self.now() / 1000;
        let trusted = by == person.signs_as() || state.trusted.contains(&by);
        // Its own nonce is replaced by the keys. Anything else is for the other computer to read first.
        let said = self.read_link(&answer, "answer.json", repo, remote)?;
        let own = said.as_ref().filter(|s| s.by == device.signs_as()).and_then(|s| s.open::<Answer>(ANSWER));
        let own_nonce = matches!(own, Some(Answer { says: Says::Nonce(_), .. }));
        if !old && remote.branches.contains_key(&answer) && !(own_nonce && (trusted || asked.is_some())) {
            if asked.is_some() {
                // Another computer of this person was faster.
                self.forget(id)?;
            }
            return Ok(());
        }
        match self.is_ours(slug, &name, &state, remote)? {
            // GitHub's list can be a moment late.
            None => return Ok(()),
            Some(false) => {
                refuse();
                return Ok(());
            }
            Some(true) => {}
        }
        if old {
            self.put(slug, repo, remote, &[(name, None), (answer, None)])?;
            return Ok(());
        }
        let say = |says: Says| -> Result<bool> {
            let signed = Signed::new(ANSWER, &Answer { id: id.to_owned(), says }, device)?;
            let commit = repo.commit(&Tree::from([("answer.json".to_owned(), repo.write(&signed.bytes())?)]), None)?;
            self.put(slug, repo, remote, &[(answer.clone(), Some(commit))])
        };
        if let Some(asked) = asked.filter(|_| !trusted) {
            if asked.refused {
                if say(Says::No(true))? {
                    self.store.with(|state| {
                        state.asked.iter_mut().filter(|a| a.id == id).for_each(|a| a.told = true);
                        Ok(())
                    })?;
                }
                return Ok(());
            }
            if !own_nonce {
                // It did not arrive before.
                return if say(Says::Nonce(asked.nonce.clone()))? { Ok(()) } else { self.forget(id) };
            }
            let Some(theirs) = ask.nonce else { return Ok(()) };
            if (by, ask.to) != (asked.by, asked.to) || committed(id, &theirs, &by, &ask.to) != asked.commit {
                refuse();
                return self.forget(id);
            }
            let number = digits(id, (&theirs, &by, &ask.to), (&asked.nonce, &device.signs_as()));
            return self.store.with(|state| {
                state.asked.iter_mut().filter(|a| a.id == id).for_each(|a| a.digits = Some(number.clone()));
                Ok(())
            });
        }
        let bundle = {
            let cache = self.cache();
            // One that misses the newest key itself is of no help.
            let newest = |c: &Chat| cache.get(&c.id).and_then(|it| it.now()).is_some_and(|now| c.keys.contains_key(&now.epoch));
            self.bundle(&state, |c| c.repo == slug && ask.chats.contains(&c.id) && newest(c), |_, _| true)?
        };
        if bundle.chats.is_empty() {
            return Ok(());
        }
        let computer: String = ask.computer.chars().take(40).collect();
        if !trusted {
            // One that already said its nonce had an answer, which is gone: it must not get another try with that.
            if ask.nonce.is_some() {
                return Ok(());
            }
            let now = self.now();
            let asked = Asked { id: id.to_owned(), repo: slug.to_owned(), computer, since: now, by, to: ask.to, commit: ask.commit, nonce: Secret::new()?, digits: None, refused: false, told: false };
            let nonce = asked.nonce.clone();
            let free = self.store.with(|state| {
                state.numbers.retain(|at| at + DAY > now);
                let free = state.asked.as_ref().is_none_or(|a| a.told) && state.numbers.len() < NUMBERS;
                if free {
                    state.numbers.push(now);
                    state.asked = Some(asked);
                }
                Ok(free)
            })?;
            return if !free || say(Says::Nonce(nonce))? { Ok(()) } else { self.forget(id) };
        }
        let sealed = seal_to(&ask.to, &sealed_about(id), &serde_json::to_vec(&bundle).map_err(|e| e.to_string())?)?;
        if say(Says::Keys(sealed))? {
            self.store.with(|state| {
                // It may ask in several repositories.
                if !state.added.contains(&computer) {
                    state.added.push(computer);
                }
                Ok(())
            })?;
        }
        Ok(())
    }

    fn forget(&self, id: &str) -> Result<()> {
        self.store.with(|state| {
            state.asked.take_if(|a| a.id == id);
            Ok(())
        })
    }

    /// What an answer brings, if it fits what the repository says now.
    fn open(&self, own: &Asking, wanted: &BTreeSet<String>, state: &State, sealed: &Blob, repo: &Repo, remote: &Remote) -> Option<Bundle> {
        let mut bundle: Bundle = serde_json::from_slice(&own.key.open_from(&sealed_about(&own.id), sealed)?).ok()?;
        let who = bundle.person.signs_as();
        bundle.chats.retain(|c| {
            let controls = remote.branches.get(&format!("c/{}/control", c.id)).and_then(|commit| read_controls(repo, &c.id, commit));
            controls.and_then(|(all, _)| Some(all.last()?.clone())).is_some_and(|now| wanted.contains(&c.id) && is_mine(&now, &state.login) == Some(&who) && c.keys.contains_key(&now.epoch))
        });
        (!bundle.chats.is_empty()).then_some(bundle)
    }

    fn read_link(&self, name: &str, path: &str, repo: &Repo, remote: &Remote) -> Result<Option<Signed>> {
        let Some(commit) = remote.branches.get(name) else { return Ok(None) };
        if repo.fetched(name).as_ref() != Some(commit) {
            repo.fetch(&[name.to_owned()])?;
        }
        Ok(repo.tree(commit).ok().and_then(|tree| Signed::read(&repo.read_one(&tree, path)?)))
    }

    /// Whether this very account pushed what the branch has. `None` while GitHub does not say.
    fn is_ours(&self, slug: &str, name: &str, state: &State, remote: &Remote) -> Result<Option<bool>> {
        let pushers = self.hub.pushers(slug, name, remote.branches.get(name).map(String::as_str))?;
        Ok((!pushers.is_empty()).then(|| pushers.iter().any(|p| p.eq_ignore_ascii_case(&state.login))))
    }

    /// Writes or, without a commit, removes branches. Whether all arrived.
    fn put(&self, slug: &str, repo: &Repo, remote: &Remote, branches: &[(String, Option<String>)]) -> Result<bool> {
        let there = branches.iter().filter(|(name, commit)| commit.is_some() || remote.branches.contains_key(name));
        let pushes: Vec<Push> = there.map(|(name, commit)| Push { branch: name.clone(), commit: commit.clone(), expect: remote.branches.get(name).cloned() }).collect();
        if pushes.is_empty() {
            return Ok(true);
        }
        let done = repo.push(&pushes)?;
        let now = self.now();
        self.store.with(|state| {
            state.repos.entry(slug.to_owned()).or_default().pushes.push(now);
            Ok(())
        })?;
        Ok(!done.contains(&false))
    }

    /// Whether another computer may answer any moment.
    pub fn expects(state: &State, slug: &str, now: u64) -> bool {
        state.asking.get(slug).is_some_and(|a| a.since + SOON > now) || state.asked.as_ref().is_some_and(|a| a.repo == slug && !a.told && a.since + SOON > now)
    }

    /// What another computer of this person needs. `which` picks the chats, and `carries` their epochs.
    fn bundle(&self, state: &State, which: impl Fn(&Chat) -> bool, carries: impl Fn(&str, u32) -> bool) -> Result<Bundle> {
        let person = state.person.clone().ok_or("There are no chats here yet.")?;
        let profile = state.profile.clone().ok_or("There is no profile yet.")?;
        let chats = state.chats.iter().filter(|c| c.standing == Standing::In && which(c)).map(|c| Carried {
            id: c.id.clone(),
            repo: c.repo.clone(),
            keys: c.keys.iter().filter(|(epoch, _)| carries(&c.id, **epoch)).map(|(epoch, keys)| (*epoch, keys.clone())).collect(),
        });
        Ok(Bundle { person, profile, chats: chats.filter(|c| !c.keys.is_empty()).collect() })
    }

    /// Becomes another computer of the person in the bundle.
    fn take(&self, bundle: Bundle) -> Result<()> {
        self.store.with(|state| {
            if state.person.as_ref() != Some(&bundle.person) {
                if state.chats.iter().any(|c| c.standing != Standing::Out) {
                    return Err("This computer already has chats. Leave them first.".into());
                }
                let computer = state.profile.as_ref().map(|p| p.computer.clone()).unwrap_or_default();
                state.person = Some(bundle.person);
                // The keys of this computer were another person's.
                state.device = Some(Secret::new()?);
                state.profile = Some(Profile { computer, ..bundle.profile });
                state.apart = false;
            }
            state.turned_down = false;
            for chat in bundle.chats {
                if state.chats.iter().any(|c| c.id == chat.id && c.standing != Standing::Out) {
                    continue;
                }
                state.chats.retain(|c| c.id != chat.id);
                state.left.retain(|id| *id != chat.id);
                state.repos.entry(chat.repo.clone()).or_default();
                let inboxes = vec![Inbox { key: Secret::new()?, replaced: None }];
                state.chats.push(Chat { id: chat.id, repo: chat.repo, standing: Standing::In, keys: chat.keys, inboxes, introduce: true, ..Chat::default() });
            }
            Ok(())
        })
    }

    /// The keys as a file that a password opens. Without the chats whose messages disappear, or it would keep those alive.
    pub fn export(&self, password: &str, memory: u32) -> Result<String> {
        let state = self.store.read()?;
        self.expire()?;
        let bundle = {
            let cache = self.cache();
            self.bundle(&state, |_| true, |chat, epoch| cache.get(chat).is_some_and(|c| c.now().is_some_and(|now| now.days == 0) && life(&c.controls, epoch) == 0))?
        };
        if bundle.chats.is_empty() {
            return Err("In all your chats messages disappear, so there is nothing to save. Open Brisa on the other computer instead: it asks for them.".into());
        }
        let salt = random::<16>()?;
        let key = stretch(password, &salt, memory)?;
        let file = KeysFile { brisa: "chat keys".into(), v: 1, memory, salt: Blob(salt.to_vec()), data: key.seal(b"keys", &serde_json::to_vec(&bundle).map_err(|e| e.to_string())?)? };
        Ok(serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?)
    }

    pub fn import(&self, text: &str, password: &str) -> Result<()> {
        let file: KeysFile = serde_json::from_str(text).map_err(|_| "This is not a file with chat keys.")?;
        if file.v != 1 || file.memory > 1 << 20 {
            return Err("This file was written by another version of Brisa.".into());
        }
        let text = stretch(password, &file.salt.0, file.memory)?.open(b"keys", &file.data).ok_or("That is not the password.")?;
        let bundle: Bundle = serde_json::from_slice(&text).map_err(|_| "The file is damaged.")?;
        let repos: Vec<String> = bundle.chats.iter().map(|c| c.repo.clone()).collect();
        self.identity()?;
        self.take(bundle)?;
        repos.iter().try_for_each(|repo| self.sync(repo))
    }
}

#[derive(Serialize, Deserialize)]
struct KeysFile {
    brisa: String,
    v: u32,
    /// KiB.
    memory: u32,
    salt: Blob,
    data: Blob,
}

/// Slow on purpose, as in vault.rs.
fn stretch(password: &str, salt: &[u8], memory: u32) -> Result<Secret> {
    let params = Params::new(memory, 3, 1, Some(32)).map_err(|e| e.to_string())?;
    let mut key = [0; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params).hash_password_into(password.as_bytes(), salt, &mut key).map_err(|e| e.to_string())?;
    Ok(Secret::from_bytes(key))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn someone_in_between_changes_the_number() {
        let new = || Secret::new().unwrap();
        let (laptop, inbox, desktop, eve) = (new().signs_as(), new().receives_as(), new().signs_as(), new());
        let (theirs, ours) = (new(), new());
        let number = |nonce: &Secret, by, to, old| digits("id", (nonce, &by, &to), (&ours, &old));
        let shown = number(&theirs, laptop, inbox, desktop);
        assert_eq!((shown.len(), shown.as_bytes()[3]), (7, b' '));
        assert_eq!(shown, number(&theirs, laptop, inbox, desktop));
        assert_ne!(shown, number(&theirs, laptop, eve.receives_as(), desktop));
        assert_ne!(shown, number(&theirs, laptop, inbox, eve.signs_as()));
        // Another nonce, picked once the number is known, does not fit what was said before.
        let said = committed("id", &theirs, &laptop, &inbox);
        assert_ne!(said, committed("id", &eve, &laptop, &inbox));
        assert_ne!(said, committed("id", &theirs, &laptop, &eve.receives_as()));
    }
}
