//! Another computer of the same person: by itself through GitHub, or with a file.
//!
//! A computer that finds a chat with its account in it, and does not have it, asks with a new key on `link/<id>/new`. One
//! that has the chat answers on `link/<id>/old`, sealed for that key. Both believe the other only if GitHub says that
//! this very account pushed it. They need not be on at the same time.

use super::{
    Failure,
    cache::{parts, read_controls},
    crypto::{Blob, Public, Secret, hex, random, seal_to},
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
/// Repositories to look into for chats that this computer does not have.
const MOST: usize = 10;

/// What this computer asked for in a repository.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Asking {
    pub id: String,
    /// Milliseconds.
    pub since: u64,
    key: Secret,
    /// The chats it wants.
    chats: BTreeSet<String>,
}

#[derive(Serialize, Deserialize)]
struct Ask {
    id: String,
    computer: String,
    to: Public,
    chats: BTreeSet<String>,
    /// Seconds.
    time: u64,
}

#[derive(Serialize, Deserialize)]
struct Answer {
    id: String,
    sealed: Blob,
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
        if !self.missing(state, &repo, &remote).0.is_empty() {
            found.elsewhere.insert(slug.to_owned());
        }
        Ok(())
    }

    /// The chats of this account that this computer does not have, and whether there are some that it cannot get because
    /// it began chats as somebody new.
    fn missing(&self, state: &State, repo: &Repo, remote: &Remote) -> (BTreeSet<String>, bool) {
        let (mut wanted, mut apart) = (BTreeSet::new(), false);
        if state.login.is_empty() {
            return (wanted, apart);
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
                apart = true;
            } else {
                wanted.insert(id.to_owned());
            }
        }
        (wanted, apart)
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
            Ok(state.asking.keys().cloned().collect())
        })?;
        slugs.iter().try_for_each(|slug| self.sync(slug))
    }

    /// Its part of a round. Whether chats came.
    pub(super) fn link(&self, slug: &str, repo: &Repo, remote: &Remote) -> Result<bool> {
        let state = self.store.read()?;
        let Some(device) = &state.device else { return Ok(false) };
        let is_id = |id: &str| id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit());
        let asks = remote.branches.keys().filter_map(|b| b.strip_prefix("link/")?.strip_suffix("/new").filter(|id| is_id(id)));
        let own = state.asking.get(slug);
        let asks: Vec<&str> = asks.filter(|id| own.is_none_or(|own| own.id != *id)).take(40).collect();
        for id in asks {
            self.answer_ask(slug, id, &state, device, repo, remote)?;
        }

        let (wanted, apart) = self.missing(&state, repo, remote);
        let mut others = self.apart.lock().unwrap();
        if apart { others.insert(slug.to_owned()) } else { others.remove(slug) };
        drop(others);
        let Some(own) = own.cloned() else {
            if !wanted.is_empty() {
                let own = Asking { id: hex(&random::<16>()?), since: self.now(), key: Secret::new()?, chats: wanted };
                // Kept first: without its key the answer would be lost.
                self.store.with(|state| {
                    state.asking.insert(slug.to_owned(), own.clone());
                    Ok(())
                })?;
                self.ask_others(slug, &own, &state, device, repo, remote)?;
            }
            return Ok(false);
        };
        let (ask, answer) = (format!("link/{}/new", own.id), format!("link/{}/old", own.id));
        if wanted.is_empty() {
            self.store.with(|state| {
                state.asking.remove(slug);
                Ok(())
            })?;
            self.put(slug, repo, remote, &[(ask, None), (answer, None)])?;
            return Ok(false);
        }
        if remote.branches.contains_key(&answer) {
            let Some(mine) = self.is_ours(slug, &answer, &state, remote)? else { return Ok(false) };
            let bundle = mine.then(|| self.open(&own, &wanted, &state, &answer, repo, remote)).flatten();
            let Some(bundle) = bundle else {
                // Too old by now, or not from this person. Without it, another one can come.
                self.put(slug, repo, remote, &[(answer, None)])?;
                return Ok(false);
            };
            self.take(bundle)?;
            self.store.with(|state| {
                state.asking.remove(slug);
                Ok(())
            })?;
            self.put(slug, repo, remote, &[(ask, None), (answer, None)])?;
            return Ok(true);
        }
        let old = own.since + LONG / 2 * 1000 < self.now();
        if own.chats != wanted || old || !remote.branches.contains_key(&ask) {
            let own = Asking { chats: wanted, since: if old { self.now() } else { own.since }, ..own };
            self.store.with(|state| {
                state.asking.insert(slug.to_owned(), own.clone());
                Ok(())
            })?;
            self.ask_others(slug, &own, &state, device, repo, remote)?;
        }
        Ok(false)
    }

    fn ask_others(&self, slug: &str, own: &Asking, state: &State, device: &Secret, repo: &Repo, remote: &Remote) -> Result<()> {
        let computer = state.profile.as_ref().map(|p| p.computer.clone()).unwrap_or_default();
        let ask = Ask { id: own.id.clone(), computer, to: own.key.receives_as(), chats: own.chats.clone(), time: self.now() / 1000 };
        let commit = repo.commit(&Tree::from([("ask.json".to_owned(), repo.write(&Signed::new(ASK, &ask, device)?.bytes())?)]), None)?;
        self.put(slug, repo, remote, &[(format!("link/{}/new", own.id), Some(commit))]).map(drop)
    }

    /// Gives another computer of this account the chats that it asks for and this one has.
    fn answer_ask(&self, slug: &str, id: &str, state: &State, device: &Secret, repo: &Repo, remote: &Remote) -> Result<()> {
        let (name, answer) = (format!("link/{id}/new"), format!("link/{id}/old"));
        let known = (name.clone(), remote.branches[&name].clone(), 0);
        if self.refused.lock().unwrap().contains(&known) {
            return Ok(());
        }
        let refuse = || _ = self.refused.lock().unwrap().insert(known.clone());
        let read = self.read_link(&name, "ask.json", repo, remote)?;
        let Some((ask, by)) = read.and_then(|s| Some((s.open::<Ask>(ASK)?, s.by))).filter(|(ask, _)| ask.id == id) else {
            refuse();
            return Ok(());
        };
        match self.is_ours(slug, &name, state, remote)? {
            // GitHub's list can be a moment late.
            None => return Ok(()),
            Some(false) => {
                refuse();
                return Ok(());
            }
            Some(true) => {}
        }
        if ask.time + LONG < self.now() / 1000 {
            self.put(slug, repo, remote, &[(name, None), (answer, None)])?;
            return Ok(());
        }
        if remote.branches.contains_key(&answer) || by == device.signs_as() || state.person.is_none() {
            return Ok(());
        }
        let bundle = {
            let cache = self.cache();
            // One that misses the newest key itself is of no help.
            let newest = |c: &Chat| cache.get(&c.id).and_then(|it| it.now()).is_some_and(|now| c.keys.contains_key(&now.epoch));
            self.bundle(state, |c| c.repo == slug && ask.chats.contains(&c.id) && newest(c), |_, _| true)?
        };
        if bundle.chats.is_empty() {
            return Ok(());
        }
        let sealed = seal_to(&ask.to, &sealed_about(id), &serde_json::to_vec(&bundle).map_err(|e| e.to_string())?)?;
        let signed = Signed::new(ANSWER, &Answer { id: id.to_owned(), sealed }, device)?;
        let commit = repo.commit(&Tree::from([("answer.json".to_owned(), repo.write(&signed.bytes())?)]), None)?;
        if self.put(slug, repo, remote, &[(answer, Some(commit))])? {
            self.store.with(|state| {
                // It may ask in several repositories.
                if !state.added.contains(&ask.computer) {
                    state.added.push(ask.computer.clone());
                }
                Ok(())
            })?;
        }
        Ok(())
    }

    /// What an answer brings, if it fits what the repository says now.
    fn open(&self, own: &Asking, wanted: &BTreeSet<String>, state: &State, name: &str, repo: &Repo, remote: &Remote) -> Option<Bundle> {
        let answer: Answer = self.read_link(name, "answer.json", repo, remote).ok()??.open(ANSWER)?;
        if answer.id != own.id {
            return None;
        }
        let mut bundle: Bundle = serde_json::from_slice(&own.key.open_from(&sealed_about(&own.id), &answer.sealed)?).ok()?;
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
        state.asking.get(slug).is_some_and(|a| a.since + SOON > now)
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
            return Err("In all your chats messages disappear, so there is nothing to save. Open Brisa on the other computer instead: they come by themselves.".into());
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
