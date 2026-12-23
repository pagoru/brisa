//! What this computer keeps: its keys, the chats and what waits to be sent, in one encrypted file. The key of the file is
//! in the system's keychain, or in Brisa's encrypted file for secrets. Received messages are not here: they are read from
//! the copy of the repository with the keys, so when a key goes, its messages go with it.

use super::{
    Failure,
    crypto::{Blob, Secret, hex, random},
    wire::{Body, Keys, Profile},
};
use crate::vault::VAULT;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    io::ErrorKind,
    path::PathBuf,
    sync::Mutex,
    time::UNIX_EPOCH,
};

type Result<T> = std::result::Result<T, Failure>;

/// The secret half of a key for one delivery.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Inbox {
    pub key: Secret,
    /// Seconds; when it was replaced by a newer one that the others can see.
    pub replaced: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Waiting {
    pub body: Body,
    /// It was tried and did not arrive.
    #[serde(default)]
    pub failed: bool,
}

/// A change of the chat that its owner asked for and the repository does not have yet.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Change {
    Invite(String),
    Uninvite(String),
    /// By the id of the person's key.
    Remove(String),
    Days(u32),
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub enum Standing {
    /// Asked, and waiting for the owner's Brisa.
    #[default]
    Joining,
    In,
    /// Taken out by an owner.
    Out,
    /// Leaving; the repository does not have it yet.
    Leaving,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Chat {
    pub id: String,
    pub repo: String,
    pub standing: Standing,
    /// Whose invitation it was, while waiting.
    #[serde(default)]
    pub by: String,
    #[serde(default)]
    pub keys: BTreeMap<u32, Keys>,
    #[serde(default)]
    pub inboxes: Vec<Inbox>,
    /// Number of the last own `Hello`, and whether a new one is due.
    #[serde(default)]
    pub hello: u64,
    #[serde(default)]
    pub introduce: bool,
    #[serde(default)]
    pub waiting: Vec<Waiting>,
    #[serde(default)]
    pub changes: Vec<Change>,
    /// The last message read of each computer.
    #[serde(default)]
    pub read: BTreeMap<String, u64>,
    /// The account that damaged the repository, until dismissed.
    #[serde(default)]
    pub damage: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Repo {
    /// Milliseconds, as all times here.
    pub checked: u64,
    /// Someone wrote.
    #[serde(default)]
    pub lively: u64,
    #[serde(default)]
    pub problem: String,
    /// Checks in a row that failed.
    #[serde(default)]
    pub failures: u32,
    /// The pushes of the last minute: those of this computer and those that it saw.
    #[serde(default)]
    pub pushes: Vec<u64>,
    #[serde(default)]
    pub own_push: u64,
    /// The default branch at its last check, when only the README was there.
    #[serde(default)]
    pub clean: String,
    /// This account is its administrator.
    #[serde(default)]
    pub admin: bool,
    /// The last online mark.
    #[serde(default)]
    pub here: u64,
    /// Join whatever invites this account.
    #[serde(default)]
    pub join: bool,
    #[serde(default)]
    pub tidied: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Invited {
    /// GitHub's number, or 0 for a repository that this account can already read. Only those are in the file.
    pub id: u64,
    pub repo: String,
    #[serde(default)]
    pub chat: String,
    pub by: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct State {
    /// Of the person, the same on all their computers.
    pub person: Option<Secret>,
    pub device: Option<Secret>,
    pub login: String,
    pub profile: Option<Profile>,
    #[serde(default)]
    pub chats: Vec<Chat>,
    #[serde(default)]
    pub repos: BTreeMap<String, Repo>,
    #[serde(default)]
    pub invitations: Vec<Invited>,
    #[serde(default)]
    pub declined: Vec<String>,
    /// Chats that were left here, so that they are not fetched from another computer.
    #[serde(default)]
    pub left: Vec<String>,
    /// By repository: what the other computers of this person are asked for.
    #[serde(default, rename = "wanting")]
    pub asking: BTreeMap<String, super::link::Asking>,
    /// Repositories and ids of asks whose branches have to go.
    #[serde(default)]
    pub withdrawn: Vec<(String, String)>,
    /// Another computer said that the number is not the same. It asks again only when told to.
    #[serde(default)]
    pub turned_down: bool,
    /// Another computer that wants the chats of this one.
    #[serde(default)]
    pub asked: Option<super::link::Asked>,
    /// The keys with which computers asked that the person confirmed.
    #[serde(default)]
    pub trusted: Vec<super::crypto::Public>,
    /// When the numbers of the last day were made, in milliseconds.
    #[serde(default)]
    pub numbers: Vec<u64>,
    /// Computers that got chats from this one, until dismissed.
    #[serde(default)]
    pub added: Vec<String>,
    /// Goes on without the chats of the other computers.
    #[serde(default)]
    pub apart: bool,
}

impl State {
    pub fn chat(&mut self, id: &str) -> Result<&mut Chat> {
        self.chats.iter_mut().find(|c| c.id == id).ok_or_else(|| "This chat is no longer here.".into())
    }
}

/// Where the key of the file is kept.
pub trait Keeper: Send + Sync {
    fn get(&self) -> Result<Option<String>>;
    fn set(&self, text: &str) -> Result<()>;
}

/// The system's keychain, or Brisa's encrypted file where there is none.
pub struct System;

const NAME: &str = "chat";

fn entry() -> Result<keyring::Entry> {
    keyring::Entry::new("Brisa chat", NAME).map_err(|e| Failure::from(format!("The system's keychain said: {e}")))
}

impl Keeper for System {
    fn get(&self) -> Result<Option<String>> {
        if keyring::Entry::store_status().is_err() {
            return Ok(VAULT.get(NAME)?);
        }
        match entry()?.get_password() {
            Ok(text) => Ok(Some(text)),
            Err(keyring::Error::NoEntry) => Ok(None),
            // Its text could have the key.
            Err(keyring::Error::BadEncoding(_) | keyring::Error::BadDataFormat(..)) => Err("The keychain has something else in the place of the chat's key.".into()),
            Err(e) => Err(format!("The system's keychain said: {e}").into()),
        }
    }

    fn set(&self, text: &str) -> Result<()> {
        if keyring::Entry::store_status().is_err() {
            return Ok(VAULT.set(NAME, text)?);
        }
        entry()?.set_password(text).map_err(|e| format!("The system's keychain said: {e}").into())
    }
}

#[derive(Serialize, Deserialize)]
struct File {
    v: u32,
    /// Which key opens it.
    key: String,
    data: Blob,
}

pub struct Store {
    folder: PathBuf,
    keeper: Box<dyn Keeper>,
    key: Mutex<Option<(String, Secret)>>,
}

fn err(e: impl std::fmt::Display) -> Failure {
    format!("The chat's file: {e}").into()
}

fn key_text((id, key): &(String, Secret)) -> String {
    format!("{id}:{}", serde_json::to_string(key).unwrap_or_default().trim_matches('"'))
}

fn keys_of(text: &str) -> Vec<(String, Secret)> {
    text.split(' ')
        .filter_map(|one| one.split_once(':'))
        .filter_map(|(id, key)| Some((id.to_owned(), serde_json::from_str(&format!("\"{key}\"")).ok()?)))
        .collect()
}

impl Store {
    pub fn new(folder: PathBuf, keeper: Box<dyn Keeper>) -> Self {
        Self { folder, keeper, key: Mutex::new(None) }
    }

    fn path(&self) -> PathBuf {
        self.folder.join("state")
    }

    /// Changes whenever any window wrote it.
    pub fn stamp(&self) -> Option<u128> {
        let time = fs::metadata(self.path()).ok()?.modified().ok()?;
        Some(time.duration_since(UNIX_EPOCH).ok()?.as_nanos())
    }

    /// Every window is a process of its own. One at a time, until it is dropped.
    pub fn alone(&self, name: &str) -> Result<fs::File> {
        let file = self.lock_file(name)?;
        file.lock().map_err(err)?;
        Ok(file)
    }

    pub fn alone_now(&self, name: &str) -> Result<Option<fs::File>> {
        let file = self.lock_file(name)?;
        Ok(file.try_lock().is_ok().then_some(file))
    }

    pub fn lock_file(&self, name: &str) -> Result<fs::File> {
        fs::create_dir_all(&self.folder).map_err(err)?;
        fs::File::create(self.folder.join(format!("{name}.lock"))).map_err(err)
    }

    fn load(&self) -> Result<Option<State>> {
        let bytes = match fs::read(self.path()) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(err(e)),
        };
        let file: File = serde_json::from_slice(&bytes).map_err(err)?;
        if file.v != 1 {
            return Err(err("written by a newer version of Brisa"));
        }
        let mut key = self.key.lock().unwrap();
        if key.as_ref().is_none_or(|(id, _)| *id != file.key) {
            let kept = self.keeper.get()?.unwrap_or_default();
            *key = keys_of(&kept).into_iter().find(|(id, _)| *id == file.key);
        }
        let (_, key) = key.as_ref().ok_or_else(|| err("its key is not in the keychain"))?;
        let text = key.open(b"state", &file.data).ok_or_else(|| err("damaged"))?;
        serde_json::from_slice(&text).map(Some).map_err(|_| err("damaged"))
    }

    /// With a new key when `forget`: an old copy of the file then cannot give back what was deleted.
    fn save(&self, state: &State, forget: bool) -> Result<()> {
        let mut key = self.key.lock().unwrap();
        let old = key.clone();
        if forget || old.is_none() {
            let new = (hex(&random::<8>()?), Secret::new()?);
            let both = [old.as_ref().map(key_text).unwrap_or_default(), key_text(&new)].join(" ");
            // Both until the file is there, so that stopping at any point loses nothing.
            self.keeper.set(both.trim())?;
            *key = Some(new);
        }
        let now = key.as_ref().unwrap();
        let data = now.1.seal(b"state", &serde_json::to_vec(state).map_err(err)?)?;
        let file = File { v: 1, key: now.0.clone(), data };
        let write = || -> std::io::Result<()> {
            use std::io::Write as _;
            let temporary = self.folder.join(format!("state.{}.tmp", std::process::id()));
            let mut options = fs::OpenOptions::new();
            options.write(true).create(true).truncate(true);
            #[cfg(unix)]
            std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
            let mut to = options.open(&temporary)?;
            to.write_all(&serde_json::to_vec(&file)?)?;
            if old.as_ref().is_none_or(|(id, _)| *id != now.0) {
                to.sync_all()?;
            }
            fs::rename(temporary, self.path())
        };
        if let Err(e) = write() {
            *key = old;
            return Err(err(e));
        }
        if old.as_ref().is_some_and(|(id, _)| *id != now.0) {
            self.keeper.set(&key_text(now))?;
        }
        Ok(())
    }

    pub fn read(&self) -> Result<State> {
        let _alone = self.alone("state")?;
        Ok(self.load()?.unwrap_or_default())
    }

    /// Changes it, for every window. Nothing is written when `change` fails or changes nothing.
    pub fn with<T>(&self, change: impl FnOnce(&mut State) -> Result<T>) -> Result<T> {
        let _alone = self.alone("state")?;
        let before = self.load()?;
        let mut state = before.clone().unwrap_or_default();
        let answer = change(&mut state)?;
        if before.as_ref() != Some(&state) {
            self.save(&state, before.is_some_and(|before| forgets(&before, &state)))?;
        }
        Ok(answer)
    }
}

/// Whether keys of `before` are gone in `after`.
fn forgets(before: &State, after: &State) -> bool {
    before.chats.iter().any(|old| match after.chats.iter().find(|c| c.id == old.id) {
        None => !old.keys.is_empty(),
        Some(new) => {
            old.keys.iter().any(|(epoch, keys)| new.keys.get(epoch) != Some(keys)) || old.inboxes.iter().any(|i| !new.inboxes.iter().any(|n| n.key == i.key))
        }
    })
}
