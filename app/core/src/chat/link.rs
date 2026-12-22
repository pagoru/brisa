//! Another computer of the same person: over GitHub while both are on, or with a file.
//!
//! The new computer commits to a number before the old one says its own, and only then both work out the six digits. So
//! nobody in between can try keys until the digits match: they would have one guess in a million.

use super::{
    Failure,
    crypto::{Blob, Public, Secret, hash, hex, random, seal_to},
    engine::Engine,
    repo::{Push, Remote, Repo, Tree},
    state::{Chat, Inbox, Standing, State},
    wire::{Keys, Profile, Signed, life},
};
use argon2::{Algorithm, Argon2, Params, Version};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

type Result<T> = std::result::Result<T, Failure>;

/// After this many milliseconds nobody is waiting anymore.
const LONG: u64 = 15 * 60_000;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Link {
    /// On the new computer.
    New { id: String, since: u64, repos: Vec<String>, key: Secret, nonce: Secret, digits: Option<String>, old: Option<Public>, revealed: bool },
    /// On the one that has the chats.
    Old { since: u64, nonce: Secret, ask: Option<Asked>, ignored: Vec<String>, add: bool, done: bool },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Asked {
    pub id: String,
    pub repo: String,
    pub computer: String,
    device: Public,
    to: Public,
    commit: String,
    pub digits: Option<String>,
}

/// From the new computer. `nonce` comes in a second one.
#[derive(Clone, Serialize, Deserialize)]
struct Ask {
    id: String,
    computer: String,
    to: Public,
    commit: String,
    nonce: Option<Secret>,
}

/// From the old one. `keys` comes in a second one, once the person said yes.
#[derive(Serialize, Deserialize)]
struct Answer {
    id: String,
    nonce: Secret,
    keys: Option<Blob>,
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

fn committed(id: &str, nonce: &Secret, device: &Public, to: &Public) -> String {
    hex(&hash("link", &[id.as_bytes(), nonce.bytes(), &device.0, &to.0]))
}

fn digits(id: &str, new: (&Secret, &Public, &Public), old: (&Secret, &Public)) -> String {
    let all = hash("digits", &[id.as_bytes(), new.0.bytes(), &new.1.0, &new.2.0, old.0.bytes(), &old.1.0]);
    let number = u64::from_be_bytes(all[..8].try_into().unwrap()) % 1_000_000;
    format!("{:03} {:03}", number / 1000, number % 1000)
}

fn sealed_about(id: &str) -> Vec<u8> {
    format!("chats for {id}").into_bytes()
}

impl Engine {
    /// On the new computer: asks in every repository of this account that has chats.
    pub fn link_begin(&self) -> Result<()> {
        self.identity()?;
        if !self.store.read()?.chats.is_empty() {
            return Err("This computer already has chats. Leave them first.".into());
        }
        let login = self.hub.login()?;
        let repos: Vec<String> = self.hub.repos()?.into_iter().take(5).collect();
        if repos.is_empty() {
            return Err(format!("@{login} has no repository with chats.").into());
        }
        let link = Link::New { id: hex(&random::<16>()?), since: self.now(), repos: repos.clone(), key: Secret::new()?, nonce: Secret::new()?, digits: None, old: None, revealed: false };
        self.store.with(|state| {
            state.link = Some(link);
            Ok(())
        })?;
        repos.iter().try_for_each(|repo| self.sync(repo))
    }

    /// On the one that has the chats: waits for the new one.
    pub fn link_wait(&self) -> Result<()> {
        self.store.with(|state| {
            state.link = Some(Link::Old { since: self.now(), nonce: Secret::new()?, ask: None, ignored: Vec::new(), add: false, done: false });
            Ok(())
        })
    }

    pub fn link_add(&self) -> Result<()> {
        let repo = self.store.with(|state| match &mut state.link {
            Some(Link::Old { ask: Some(ask), add, .. }) if ask.digits.is_some() => {
                *add = true;
                Ok(ask.repo.clone())
            }
            _ => Err("The other computer is no longer asking.".into()),
        })?;
        self.sync(&repo)
    }

    /// Stops. On the old computer an ask that was refused does not come back.
    pub fn link_stop(&self) -> Result<()> {
        self.store.with(|state| {
            state.link = None;
            Ok(())
        })
    }

    /// The repositories to look at more often, while two computers look for each other.
    pub fn linking(state: &State) -> Vec<String> {
        match &state.link {
            Some(Link::New { repos, .. }) => repos.clone(),
            Some(Link::Old { done: false, .. }) => {
                let mut all: Vec<String> = state.chats.iter().map(|c| c.repo.clone()).collect();
                all.sort();
                all.dedup();
                all
            }
            _ => Vec::new(),
        }
    }

    /// Its part of a round.
    pub(super) fn link(&self, slug: &str, state: &State, repo: &Repo, remote: &Remote) -> Result<()> {
        let (Some(link), Some(device)) = (&state.link, &state.device) else { return Ok(()) };
        let since = match link {
            Link::New { since, .. } | Link::Old { since, .. } => *since,
        };
        if since + LONG < self.now() {
            return self.link_stop();
        }
        let mine: Vec<String> = remote.branches.keys().filter(|b| b.starts_with("link/")).take(40).cloned().collect();
        repo.fetch(&mine)?;
        let read = |branch: &str, path: &str| -> Option<Signed> { Signed::read(&repo.read_one(&repo.tree(remote.branches.get(branch)?).ok()?, path)?) };
        let put = |branch: String, path: &str, signed: &Signed| -> Result<bool> {
            let commit = repo.commit(&Tree::from([(path.to_owned(), repo.write(&signed.bytes())?)]), None)?;
            let expect = remote.branches.get(&branch).cloned();
            Ok(repo.push(&[Push { branch, commit: Some(commit), expect }])? == [true])
        };
        let me = device.signs_as();

        match link.clone() {
            Link::New { id, key, nonce, digits: shown, revealed, old, repos, .. } => {
                let (ask, answer) = (format!("link/{id}/new"), format!("link/{id}/old"));
                let to = key.receives_as();
                let computer = state.profile.as_ref().map(|p| p.computer.clone()).unwrap_or_default();
                let mut text = Ask { id: id.clone(), computer, to, commit: committed(&id, &nonce, &me, &to), nonce: None };
                if !remote.branches.contains_key(&ask) {
                    if old.is_none() {
                        put(ask, "ask.json", &Signed::new(ASK, &text, device)?)?;
                    }
                    return Ok(());
                }
                let Some(signed) = read(&answer, "answer.json") else { return Ok(()) };
                let Some(said) = signed.open::<Answer>(ANSWER).filter(|a| a.id == id && old.is_none_or(|old| old == signed.by)) else { return Ok(()) };
                if !revealed {
                    // From here on this is the only computer that it listens to.
                    let number = digits(&id, (&nonce, &me, &to), (&said.nonce, &signed.by));
                    self.store.with(|state| {
                        if let Some(Link::New { digits, old, revealed, repos, .. }) = &mut state.link {
                            (*digits, *old, *revealed, *repos) = (Some(number), Some(signed.by), true, vec![slug.to_owned()]);
                        }
                        Ok(())
                    })?;
                    text.nonce = Some(nonce);
                    put(ask, "ask.json", &Signed::new(ASK, &text, device)?)?;
                    return Ok(());
                }
                let Some(sealed) = said.keys.filter(|_| shown.is_some_and(|n| n == digits(&id, (&nonce, &me, &to), (&said.nonce, &signed.by)))) else { return Ok(()) };
                let bundle = key.open_from(&sealed_about(&id), &sealed).and_then(|text| serde_json::from_slice(&text).ok()).ok_or("The chats could not be opened")?;
                self.take(bundle)?;
                self.link_stop()?;
                // Both are in the way now, also in the other repositories that were asked.
                let gone: Vec<Push> = [ask, answer].into_iter().map(|branch| Push { expect: remote.branches.get(&branch).cloned(), branch, commit: None }).collect();
                repo.push(&gone)?;
                let _ = repos;
            }
            Link::Old { nonce, ask: known, ignored, add, done, .. } => {
                if done {
                    return Ok(());
                }
                if let Some(known) = known {
                    if known.repo != slug {
                        return Ok(());
                    }
                    let (name, answer) = (format!("link/{}/new", known.id), format!("link/{}/old", known.id));
                    let Some(text) = read(&name, "ask.json").filter(|s| s.by == known.device).and_then(|s| s.open::<Ask>(ASK)) else {
                        // The new computer stopped.
                        return self.store.with(|state| {
                            if let Some(Link::Old { ask, ignored, .. }) = &mut state.link {
                                ignored.push(known.id);
                                *ask = None;
                            }
                            Ok(())
                        });
                    };
                    if known.digits.is_none() {
                        let Some(theirs) = text.nonce.filter(|n| committed(&known.id, n, &known.device, &known.to) == known.commit) else { return Ok(()) };
                        let number = digits(&known.id, (&theirs, &known.device, &known.to), (&nonce, &me));
                        return self.store.with(|state| {
                            if let Some(Link::Old { ask: Some(ask), .. }) = &mut state.link {
                                ask.digits = Some(number);
                            }
                            Ok(())
                        });
                    }
                    if add {
                        let bundle = self.bundle(state, |_, _| true)?;
                        let sealed = seal_to(&known.to, &sealed_about(&known.id), &serde_json::to_vec(&bundle).map_err(|e| e.to_string())?)?;
                        let signed = Signed::new(ANSWER, &Answer { id: known.id.clone(), nonce, keys: Some(sealed) }, device)?;
                        if put(answer, "answer.json", &signed)? {
                            return self.store.with(|state| {
                                if let Some(Link::Old { done, .. }) = &mut state.link {
                                    *done = true;
                                }
                                Ok(())
                            });
                        }
                    }
                    return Ok(());
                }
                for name in &mine {
                    let Some(id) = name.strip_prefix("link/").and_then(|n| n.strip_suffix("/new")).filter(|id| !ignored.iter().any(|i| i == id)) else { continue };
                    let Some(signed) = read(name, "ask.json") else { continue };
                    let Some(text) = signed.open::<Ask>(ASK).filter(|a| a.id == id && a.nonce.is_none() && signed.by != me) else { continue };
                    let pushers = self.hub.pushers(slug, name, remote.branches.get(name).map(String::as_str))?;
                    if !pushers.iter().any(|p| p.eq_ignore_ascii_case(&state.login)) {
                        continue;
                    }
                    let asked = Asked { id: id.to_owned(), repo: slug.to_owned(), computer: text.computer, device: signed.by, to: text.to, commit: text.commit, digits: None };
                    if put(format!("link/{id}/old"), "answer.json", &Signed::new(ANSWER, &Answer { id: id.to_owned(), nonce, keys: None }, device)?)? {
                        self.store.with(|state| {
                            if let Some(Link::Old { ask, .. }) = &mut state.link {
                                *ask = Some(asked);
                            }
                            Ok(())
                        })?;
                    }
                    break;
                }
            }
        }
        Ok(())
    }

    /// What another computer of this person needs. `carries` picks the epochs of each chat.
    fn bundle(&self, state: &State, carries: impl Fn(&str, u32) -> bool) -> Result<Bundle> {
        let person = state.person.clone().ok_or("There are no chats here yet.")?;
        let profile = state.profile.clone().ok_or("There is no profile yet.")?;
        let chats = state.chats.iter().filter(|c| c.standing == Standing::In).map(|c| Carried {
            id: c.id.clone(),
            repo: c.repo.clone(),
            keys: c.keys.iter().filter(|(epoch, _)| carries(&c.id, **epoch)).map(|(epoch, keys)| (*epoch, keys.clone())).collect(),
        });
        Ok(Bundle { person, profile, chats: chats.filter(|c| !c.keys.is_empty()).collect() })
    }

    /// Becomes another computer of the person in the bundle.
    fn take(&self, bundle: Bundle) -> Result<()> {
        self.store.with(|state| {
            if !state.chats.is_empty() {
                return Err("This computer already has chats. Leave them first.".into());
            }
            let computer = state.profile.as_ref().map(|p| p.computer.clone()).unwrap_or_default();
            state.person = Some(bundle.person);
            // The same keys twice would make two computers write in one place.
            state.device = Some(Secret::new()?);
            state.profile = Some(Profile { computer, ..bundle.profile });
            for chat in bundle.chats {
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
            self.bundle(&state, |chat, epoch| cache.get(chat).is_some_and(|c| c.now().is_some_and(|now| now.days == 0) && life(&c.controls, epoch) == 0))?
        };
        if bundle.chats.is_empty() {
            return Err("In all your chats messages disappear, so there is nothing to save. Use both computers at once instead.".into());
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
