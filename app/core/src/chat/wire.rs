//! What goes to the repository. Everything is signed as the exact text that was sent, and says which chat it is for.
//!
//! `c/<chat>/control`      `<n>.json`: who is in, and the chat's key sealed for each computer. Only owners write.
//! `c/<chat>/d-<device>`   `hello.json` and `m/<block>/<seq>.json`: what one computer says. Only it writes.
//! `c/<chat>/p-<device>`   `here.json`: that it is online. Overwritten each time.
//! `c/<chat>/j-<device>`   `join.json`: an invited account asking to come in.
//! `link/<id>/new`, `/old`  two computers of one person finding each other (link.rs).

use super::crypto::{Blob, Hourly, Public, Secret, hash, hex, pad, seal_to, unpad};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::collections::BTreeMap;

type Result<T> = std::result::Result<T, String>;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Signed {
    pub data: String,
    pub by: Public,
    sig: Blob,
}

impl Signed {
    pub fn new(label: &str, data: &impl Serialize, key: &Secret) -> Result<Self> {
        let data = serde_json::to_string(data).map_err(|e| e.to_string())?;
        let sig = key.sign(label, &[data.as_bytes()]);
        Ok(Self { data, by: key.signs_as(), sig })
    }

    pub fn read(bytes: &[u8]) -> Option<Self> {
        serde_json::from_slice(bytes).ok()
    }

    pub fn bytes(&self) -> Vec<u8> {
        serde_json::to_vec(self).expect("plain data")
    }

    /// What it says, if the signature is right.
    pub fn open<T: DeserializeOwned>(&self, label: &str) -> Option<T> {
        self.by.verify(label, &[self.data.as_bytes()], &self.sig).then(|| serde_json::from_str(&self.data).ok())?
    }
}

/// A computer of a person, as that person's own key confirms.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Cert {
    pub who: Public,
    pub device: Public,
    sig: Blob,
}

impl Cert {
    pub fn new(person: &Secret, device: &Public) -> Self {
        Self { who: person.signs_as(), device: *device, sig: person.sign("computer", &[&device.0]) }
    }

    pub fn holds(&self) -> bool {
        self.who.verify("computer", &[&self.device.0], &self.sig)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Member {
    pub who: Public,
    /// The GitHub account, which GitHub confirmed to the owner's Brisa.
    pub login: String,
    #[serde(default)]
    pub owner: bool,
    /// Those that were known when this was written. Others show their own `Cert`.
    pub devices: Vec<Public>,
}

/// The chat's key for one computer.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Wrap {
    /// Which of the computer's keys it is for. Each is used for one delivery.
    pub to: Public,
    pub hour: u64,
    sealed: Blob,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Control {
    pub v: u32,
    pub chat: String,
    pub salt: Blob,
    /// Whose chat it is: `chat` is made from this, so nobody else can begin the same one.
    pub founder: Public,
    pub n: u32,
    pub prev: String,
    /// The computer that wrote this.
    pub cert: Cert,
    /// Seconds.
    pub time: u64,
    /// The number of the chat's key. A new one starts when somebody joins or leaves.
    pub epoch: u32,
    /// The first hour of that key.
    pub hour: u64,
    /// How long messages last. 0 is for good.
    pub days: u32,
    pub members: Vec<Member>,
    /// Accounts that may join.
    pub invites: Vec<String>,
    pub wraps: BTreeMap<String, Wrap>,
    /// Sealed.
    pub name: Blob,
}

impl Control {
    pub fn chat_id(founder: &Public, salt: &Blob) -> String {
        hex(&hash("chat", &[&founder.0, &salt.0])[..16])
    }

    pub fn member(&self, who: &Public) -> Option<&Member> {
        self.members.iter().find(|m| m.who == *who)
    }

    pub fn invites(&self, login: &str) -> bool {
        self.invites.iter().any(|i| i.eq_ignore_ascii_case(login))
    }
}

/// What an epoch has besides its hourly key: a key for profiles, names and online marks, which must outlast messages.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Keys {
    pub hourly: Hourly,
    pub steady: Secret,
}

/// Every entry of a chat, if each one follows the one before and an owner of that one signed it.
/// The year 2100, in hours: no entry can be later.
const LAST_HOUR: u64 = 1_139_544;

pub fn controls(chat: &str, files: &[Vec<u8>]) -> Option<Vec<Control>> {
    let mut all: Vec<Control> = Vec::new();
    let mut prev = String::new();
    for (n, bytes) in files.iter().enumerate() {
        let signed = Signed::read(bytes)?;
        let it: Control = signed.open(CONTROL)?;
        let allowed = match all.last() {
            None => it.cert.who == it.founder && Control::chat_id(&it.founder, &it.salt) == chat && it.epoch == 1,
            Some(last) => {
                last.member(&it.cert.who).is_some_and(|m| m.owner)
                    && (it.founder, &it.salt) == (last.founder, &last.salt)
                    && (it.epoch == last.epoch && it.hour == last.hour && it.days == last.days || it.epoch == last.epoch + 1)
            }
        };
        if !allowed || it.v != 1 || it.hour > LAST_HOUR || it.chat != chat || it.n as usize != n || it.prev != prev || it.cert.device != signed.by || !it.cert.holds() {
            return None;
        }
        prev = file_hash(bytes);
        all.push(it);
    }
    (!all.is_empty()).then_some(all)
}

/// The days that messages of an epoch last. Each time has a key of its own, so a longer one never keeps older messages;
/// a shorter one takes them too. 0 is for good.
pub fn life(controls: &[Control], epoch: u32) -> u32 {
    controls.iter().filter(|c| c.epoch >= epoch && c.days > 0).map(|c| c.days).min().unwrap_or(0)
}

/// The first hour that can still be read in an epoch, and whether nothing of it can.
pub fn oldest(controls: &[Control], epoch: u32, now: u64) -> (u64, bool) {
    let start = controls.iter().find(|c| c.epoch == epoch).map_or(0, |c| c.hour);
    let life = life(controls, epoch);
    if life == 0 {
        return (start, false);
    }
    let first = now.saturating_sub(u64::from(life) * 24).max(start);
    let next = controls.iter().find(|c| c.epoch > epoch).map(|c| c.hour);
    // An hour more, for what was on its way when the key changed.
    (first, next.is_some_and(|next| next + 1 < first))
}

pub fn file_hash(bytes: &[u8]) -> String {
    hex(&hash("file", &[bytes]))
}

pub const CONTROL: &str = "control";
pub const HELLO: &str = "hello";
pub const JOIN: &str = "join";
pub const HERE: &str = "here";
pub const LETTER: &str = "message";

fn about(chat: &str, epoch: u32, hour: u64) -> Vec<u8> {
    format!("{chat} {epoch} {hour}").into_bytes()
}

impl Keys {
    pub fn new(hour: u64) -> Result<Self> {
        Ok(Self { hourly: Hourly::new(hour, Secret::new()?), steady: Secret::new()? })
    }

    pub fn wrap(&self, chat: &str, epoch: u32, to: &Public) -> Result<Wrap> {
        let hour = self.hourly.hour;
        let keys = [*self.hourly.bytes(), *self.steady.bytes()].concat();
        Ok(Wrap { to: *to, hour, sealed: seal_to(to, &about(chat, epoch, hour), &keys)? })
    }

    pub fn unwrap(wrap: &Wrap, chat: &str, epoch: u32, key: &Secret) -> Option<Self> {
        let keys: [u8; 64] = key.open_from(&about(chat, epoch, wrap.hour), &wrap.sealed)?.try_into().ok()?;
        let half = |at: usize| Secret::from_bytes(keys[at..at + 32].try_into().unwrap());
        Some(Self { hourly: Hourly::new(wrap.hour, half(0)), steady: half(32) })
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Profile {
    pub name: String,
    pub tone: u32,
    /// A small `data:` picture, or empty.
    #[serde(default)]
    pub picture: String,
    /// Of the computer that sends it.
    pub computer: String,
    pub online: bool,
    /// Milliseconds, when it was changed: the newest of a person's computers counts.
    #[serde(default)]
    pub at: u64,
}

/// How a computer introduces itself in a chat.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Hello {
    pub chat: String,
    pub cert: Cert,
    /// Goes up with each change.
    pub n: u64,
    /// For the next delivery of a chat key.
    pub to: Public,
    /// The newest chat key it has.
    pub epoch: u32,
    /// Sealed with the steady key of that epoch.
    pub profile: Option<Blob>,
    /// The person left.
    #[serde(default)]
    pub gone: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Join {
    pub chat: String,
    pub cert: Cert,
    pub login: String,
    pub to: Public,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Here {
    pub chat: String,
    pub epoch: u32,
    pub sealed: Blob,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Presence {
    pub time: u64,
    pub on: bool,
    /// Seconds until the next mark at the latest.
    pub every: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Letter {
    pub chat: String,
    pub seq: u64,
    /// Of the message before, so that a gap or a swap shows.
    pub prev: String,
    pub epoch: u32,
    pub hour: u64,
    sealed: Blob,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Quote {
    pub path: String,
    pub from: u32,
    pub to: u32,
    pub code: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Body {
    /// So that one sent again is not shown twice.
    pub id: String,
    /// Seconds, by the clock of its author.
    pub time: u64,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quote: Option<Quote>,
    /// The author's new name, as a note.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub renamed: Option<String>,
    /// The last message its author had from each computer: it never shows above those.
    #[serde(default)]
    pub seen: BTreeMap<String, u64>,
}

impl Letter {
    fn about(chat: &str, seq: u64, epoch: u32, hour: u64) -> Vec<u8> {
        format!("{chat} {seq} {epoch} {hour}").into_bytes()
    }

    pub fn seal(chat: &str, seq: u64, prev: &str, epoch: u32, key: &Hourly, device: &Public, body: &Body) -> Result<Self> {
        let text = pad(serde_json::to_vec(body).map_err(|e| e.to_string())?);
        let sealed = key.of(device).seal(&Self::about(chat, seq, epoch, key.hour), &text)?;
        Ok(Self { chat: chat.into(), seq, prev: prev.into(), epoch, hour: key.hour, sealed })
    }

    /// `key` must be the one of its hour.
    pub fn open(&self, key: &Hourly, device: &Public) -> Option<Body> {
        let text = key.of(device).open(&Self::about(&self.chat, self.seq, self.epoch, self.hour), &self.sealed)?;
        serde_json::from_slice(&unpad(text)?).ok()
    }
}

pub fn letter_path(seq: u64) -> String {
    // In blocks, so that a commit in a long chat does not have to write one huge folder again.
    format!("m/{}/{seq}.json", seq / 256)
}

pub fn letter_at(path: &str) -> Option<u64> {
    let seq = path.strip_prefix("m/")?.split_once('/')?.1.strip_suffix(".json")?.parse().ok()?;
    (letter_path(seq) == path).then_some(seq)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_an_hour_that_cannot_be() {
        let (person, device) = (Secret::new().unwrap(), Secret::new().unwrap());
        let (founder, me) = (person.signs_as(), device.signs_as());
        let salt = Blob(vec![1; 16]);
        let id = Control::chat_id(&founder, &salt);
        let chat = |hour| {
            let member = Member { who: founder, login: "a".into(), owner: true, devices: vec![me] };
            let control = Control {
                v: 1, chat: id.clone(), salt: salt.clone(), founder, n: 0, prev: String::new(), cert: Cert::new(&person, &me), time: 0, epoch: 1, hour, days: 0,
                members: vec![member], invites: vec![], wraps: BTreeMap::new(), name: Blob(vec![]),
            };
            controls(&id, &[Signed::new(CONTROL, &control, &device).unwrap().bytes()])
        };
        assert!(chat(500_000).is_some());
        assert!(chat(u64::MAX).is_none());
    }
}
