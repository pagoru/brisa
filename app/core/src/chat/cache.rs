//! What the local copy of a chat says, opened with the keys of this computer. In memory only.

use super::{
    repo::Repo,
    state::Chat,
    wire::{self, Body, Control, Hello, Here, Letter, Presence, Profile, Signed, letter_at, oldest},
};
use std::collections::{BTreeMap, HashMap};

type Result<T> = std::result::Result<T, String>;

/// How far ahead the clock of someone else may be, in hours.
const AHEAD: u64 = 48;

pub struct Read {
    /// Of the file, as git names it.
    pub file: String,
    pub hash: String,
    pub letter: Letter,
    /// `None` when it cannot be opened: from before this person joined, or gone.
    pub body: Option<Body>,
    /// It has a key and does not open: changed or damaged.
    pub bad: bool,
}

pub struct Device {
    tip: String,
    pub hello: Hello,
    pub profile: Option<Profile>,
    pub letters: BTreeMap<u64, Read>,
    pub here: Option<Presence>,
    here_tip: String,
}

impl Device {
    pub fn last(&self) -> Option<(&u64, &Read)> {
        self.letters.last_key_value()
    }
}

#[derive(Default)]
pub struct Cached {
    tip: String,
    pub controls: Vec<Control>,
    /// Of the last control, for the next one.
    pub last_hash: String,
    pub name: String,
    pub devices: BTreeMap<String, Device>,
}

pub fn branch(chat: &str, rest: &str) -> String {
    format!("c/{chat}/{rest}")
}

/// `c/<chat>/<rest>`, when it is one of Brisa's names.
pub fn parts(branch: &str) -> Option<(&str, &str)> {
    let (chat, rest) = branch.strip_prefix("c/")?.split_once('/')?;
    let id = |text: &str| text.len() == 32 && text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
    let known = rest == "control" || ["d-", "p-", "j-"].iter().any(|kind| rest.strip_prefix(kind).is_some_and(id));
    (id(chat) && known).then_some((chat, rest))
}

/// The entries at a commit, and the hash of the last one.
pub fn read_controls(repo: &Repo, chat: &str, commit: &str) -> Option<(Vec<Control>, String)> {
    let tree = repo.tree(commit).ok()?;
    let ids: Vec<String> = (0..tree.len()).map_while(|n| tree.get(&format!("{n}.json")).cloned()).collect();
    let files: Vec<Vec<u8>> = repo.read(&ids).ok()?.into_iter().collect::<Option<_>>()?;
    Some((wire::controls(chat, &files)?, wire::file_hash(files.last()?)))
}

pub fn read_hello(repo: &Repo, chat: &str, device: &str, commit: &str) -> Option<Hello> {
    let signed = Signed::read(&repo.read_one(&repo.tree(commit).ok()?, "hello.json")?)?;
    let hello: Hello = signed.open(wire::HELLO)?;
    let fits = signed.by.id() == device && hello.cert.device == signed.by && hello.cert.holds() && hello.chat == chat;
    fits.then_some(hello)
}

impl Cached {
    pub fn now(&self) -> Option<&Control> {
        self.controls.last()
    }

    /// Whether a message of this epoch and hour can still be read, or could by someone with its key.
    pub fn lives(&self, epoch: u32, hour: u64, now: u64) -> bool {
        let (first, over) = oldest(&self.controls, epoch, now);
        !over && hour >= first
    }

    /// Reads what is new. `seen` are the checked branches of the repository.
    pub fn refresh(&mut self, repo: &Repo, chat: &Chat, seen: &BTreeMap<String, String>, now: u64) -> Result<()> {
        let Some(tip) = seen.get(&branch(&chat.id, "control")) else { return Ok(()) };
        if *tip != self.tip {
            let (controls, hash) = read_controls(repo, &chat.id, tip).ok_or("The copy of the chat is damaged")?;
            (self.controls, self.last_hash, self.tip) = (controls, hash, tip.clone());
        }
        let last = self.controls.last().unwrap();
        if let Some(name) = chat.keys.get(&last.epoch).and_then(|k| k.steady.open(name_about(&chat.id).as_bytes(), &last.name)) {
            self.name = String::from_utf8_lossy(&name).into_owned();
        }

        for (name, tip) in seen {
            let Some((id, rest)) = parts(name).filter(|(id, _)| *id == chat.id) else { continue };
            if let Some(device) = rest.strip_prefix("d-") {
                self.device(repo, chat, id, device, tip)?;
            }
        }
        self.devices.retain(|id, _| seen.contains_key(&branch(&chat.id, &format!("d-{id}"))));
        for (id, device) in &mut self.devices {
            if let Some(tip) = seen.get(&branch(&chat.id, &format!("p-{id}"))).filter(|tip| **tip != device.here_tip) {
                device.here_tip = tip.clone();
                device.here = read_here(repo, chat, id, tip).or(device.here.take());
            }
        }
        self.open(chat, now);
        Ok(())
    }

    fn device(&mut self, repo: &Repo, chat: &Chat, id: &str, device: &str, tip: &str) -> Result<()> {
        if self.devices.get(device).is_some_and(|d| d.tip == tip) {
            return Ok(());
        }
        let Some(hello) = read_hello(repo, id, device, tip) else { return Ok(()) };
        let public = hello.cert.device;
        let mut old = self.devices.remove(device);
        let known = old.as_mut().map(|d| std::mem::take(&mut d.letters)).unwrap_or_default();
        let mut known: HashMap<String, Read> = known.into_values().map(|r| (r.file.clone(), r)).collect();
        let tree = repo.tree(tip)?;
        let files: Vec<(u64, String)> = tree.iter().filter_map(|(path, file)| Some((letter_at(path)?, file.clone()))).collect();
        let new: Vec<String> = files.iter().filter(|(_, file)| !known.contains_key(file)).map(|(_, file)| file.clone()).collect();
        let mut texts: HashMap<String, Vec<u8>> = new.iter().cloned().zip(repo.read(&new)?).filter_map(|(file, text)| Some((file, text?))).collect();
        let mut letters = BTreeMap::new();
        for (seq, file) in files {
            if let Some(read) = known.remove(&file) {
                letters.insert(seq, read);
                continue;
            }
            let Some(text) = texts.remove(&file) else { continue };
            let Some(signed) = Signed::read(&text).filter(|s| s.by == public) else { continue };
            let Some(letter) = signed.open::<Letter>(wire::LETTER).filter(|l| l.chat == chat.id && l.seq == seq) else { continue };
            letters.insert(seq, Read { file, hash: wire::file_hash(&text), letter, body: None, bad: false });
        }
        let profile = old.as_mut().and_then(|d| d.profile.take());
        let (here, here_tip) = old.map(|d| (d.here, d.here_tip)).unwrap_or_default();
        self.devices.insert(device.to_owned(), Device { tip: tip.to_owned(), hello, profile, letters, here, here_tip });
        Ok(())
    }

    /// Opens what the keys can open, and forgets what nobody may read anymore.
    pub fn open(&mut self, chat: &Chat, now: u64) {
        let controls = &self.controls;
        for device in self.devices.values_mut() {
            let hello = &device.hello;
            if let Some(sealed) = &hello.profile
                && let Some(keys) = chat.keys.get(&hello.epoch)
                && let Some(text) = keys.steady.open(profile_about(&chat.id, hello).as_bytes(), sealed)
                && let Ok(profile) = serde_json::from_slice(&text)
            {
                device.profile = Some(profile);
            }
            for (epoch, keys) in &chat.keys {
                let (first, over) = oldest(controls, *epoch, now);
                let member = controls.iter().any(|c| c.epoch == *epoch && c.member(&hello.cert.who).is_some());
                let mut closed: Vec<&mut Read> = device
                    .letters
                    .values_mut()
                    .filter(|r| r.letter.epoch == *epoch && r.body.is_none() && !r.bad && member && !over)
                    .filter(|r| r.letter.hour >= first.max(keys.hourly.hour) && r.letter.hour <= now + AHEAD)
                    .collect();
                // In order, so that each hour's key is worked out once.
                closed.sort_by_key(|r| r.letter.hour);
                let mut key = keys.hourly.clone();
                for read in closed {
                    key.advance(read.letter.hour);
                    read.body = read.letter.open(&key, &hello.cert.device);
                    read.bad = read.body.is_none();
                }
            }
            for read in device.letters.values_mut() {
                let (first, over) = oldest(controls, read.letter.epoch, now);
                if over || read.letter.hour < first || !chat.keys.contains_key(&read.letter.epoch) {
                    read.body = None;
                }
            }
        }
    }

    pub fn profile(&self, who: &super::crypto::Public) -> Option<&Profile> {
        // The newest that any of the person's computers sent.
        self.devices.values().filter(|d| d.hello.cert.who == *who).filter_map(|d| d.profile.as_ref()).max_by_key(|p| p.at)
    }
}

pub fn name_about(chat: &str) -> String {
    format!("name {chat}")
}

pub fn profile_about(chat: &str, hello: &Hello) -> String {
    format!("profile {chat} {} {}", hello.cert.device.id(), hello.epoch)
}

pub fn here_about(chat: &str, device: &str, epoch: u32) -> String {
    format!("here {chat} {device} {epoch}")
}

fn read_here(repo: &Repo, chat: &Chat, device: &str, commit: &str) -> Option<Presence> {
    let signed = Signed::read(&repo.read_one(&repo.tree(commit).ok()?, "here.json")?)?;
    let here: Here = signed.open(wire::HERE).filter(|h: &Here| h.chat == chat.id && signed.by.id() == device)?;
    let text = chat.keys.get(&here.epoch)?.steady.open(here_about(&chat.id, device, here.epoch).as_bytes(), &here.sealed)?;
    serde_json::from_slice(&text).ok()
}
