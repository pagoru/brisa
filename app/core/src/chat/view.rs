//! What the card shows.

use super::{
    Failure,
    cache::Cached,
    crypto::Public,
    engine::{Engine, PER, PUSHES, allowed},
    state::{Chat, Invited, Standing, State},
    wire::{Body, Profile, Quote, life},
};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// The newest messages of a chat that are sent to the window.
const MOST: usize = 500;

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub login: String,
    pub profile: Option<Profile>,
    pub chats: Vec<ChatView>,
    pub invitations: Vec<Invited>,
    /// An invitation was accepted and its chat has not come yet.
    pub joining: bool,
    /// About the chats of this account on its other computers: `found` until asked for, `asked` until one answers,
    /// `refused` when the person said no there, or `apart` when this one began its own.
    pub elsewhere: Option<&'static str>,
    /// What both computers show while this one waits for its chats.
    pub digits: Option<String>,
    /// Another computer of this account wants the chats.
    pub asks: Option<Asks>,
    /// Computers that got the chats from this one.
    pub added: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Asks {
    pub computer: String,
    pub digits: Option<String>,
    /// The person said no, until dismissed.
    pub refused: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatView {
    pub id: String,
    pub name: String,
    pub repo: String,
    pub days: u32,
    pub owner: bool,
    /// `joining`, `in` or `out`.
    pub standing: &'static str,
    /// Who invited, while joining.
    pub by: String,
    pub members: Vec<MemberView>,
    pub messages: Vec<Message>,
    pub invited: Vec<String>,
    pub unread: usize,
    pub damage: Option<String>,
    pub problem: String,
    /// Milliseconds since 1970, as the two below.
    pub checked: u64,
    /// Pushes that GitHub recommends in a minute, and when each of the used ones is free again.
    pub limit: usize,
    pub used: Vec<u64>,
    /// When a message written now goes out.
    pub next: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberView {
    pub id: String,
    pub name: String,
    pub login: String,
    pub tone: u32,
    pub picture: String,
    pub computers: Vec<String>,
    pub me: bool,
    pub owner: bool,
    pub online: bool,
    /// Seconds since 1970.
    pub seen: Option<u64>,
}

#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    /// The id of a member, or empty for a note.
    pub by: String,
    /// The name, also of who is not in the chat anymore.
    pub name: String,
    pub me: bool,
    /// Seconds since 1970.
    pub at: u64,
    pub text: String,
    pub quote: Option<Quote>,
    /// `sending`, `failed`, or `sent`.
    pub state: Option<&'static str>,
    /// `joined`, `gone`, `days`, `renamed`, `missing` or `changed`.
    pub note: Option<&'static str>,
    pub days: Option<u32>,
    /// When it disappears, in seconds since 1970.
    pub until: Option<u64>,
}

struct Item<'a> {
    device: &'a str,
    seq: u64,
    who: Public,
    epoch: u32,
    hour: u64,
    body: Option<&'a Body>,
    note: Option<&'static str>,
}

/// By time, but never above a message that its author had seen.
fn ordered<'a>(mut queues: BTreeMap<&'a str, Vec<Item<'a>>>) -> Vec<Item<'a>> {
    queues.values_mut().for_each(|q| q.reverse());
    let mut all = Vec::new();
    loop {
        let waits: HashMap<&str, u64> = queues.iter().filter_map(|(id, q)| Some((*id, q.last()?.seq))).collect();
        let free = |item: &Item| item.body.is_none_or(|b| b.seen.iter().all(|(id, seq)| id == item.device || waits.get(id.as_str()).is_none_or(|next| next > seq)));
        let time = |item: &Item| item.body.map_or(item.hour * 3600, |b| b.time);
        let heads = || queues.iter().filter_map(|(id, q)| Some((*id, q.last()?)));
        // Two that claim to have seen each other cannot hold up the rest.
        let next = heads().filter(|(_, i)| free(i)).min_by_key(|(_, i)| time(i)).or_else(|| heads().min_by_key(|(_, i)| time(i))).map(|(id, _)| id);
        let Some(next) = next else { return all };
        all.extend(queues.get_mut(next).unwrap().pop());
    }
}

fn person(cached: &Cached, who: &Public) -> (String, u32, String) {
    let login = cached.controls.iter().rev().find_map(|c| c.member(who)).map(|m| m.login.clone()).unwrap_or_default();
    match cached.profile(who) {
        Some(p) => (p.name.clone(), p.tone, p.picture.clone()),
        None => (login, 260, String::new()),
    }
}

fn messages(chat: &Chat, cached: &Cached, me: &Public) -> Vec<Message> {
    let mut queues: BTreeMap<&str, Vec<Item>> = BTreeMap::new();
    for (id, device) in &cached.devices {
        let mut queue: Vec<Item> = Vec::new();
        let mut before: Option<(u64, &str)> = None;
        for (seq, read) in &device.letters {
            let item = |body, note| Item { device: id, seq: *seq, who: device.hello.cert.who, epoch: read.letter.epoch, hour: read.letter.hour, body, note };
            let gap = before.is_some_and(|(last, hash)| last + 1 != *seq || read.letter.prev != hash);
            before = Some((*seq, &read.hash));
            // Only between two that can be read: what disappeared is not missing.
            if gap && read.body.is_some() && queue.last().is_some_and(|i| i.body.is_some()) {
                queue.push(item(None, Some("missing")));
            }
            if read.bad {
                queue.push(item(None, Some("changed")));
            } else if let Some(body) = &read.body {
                queue.push(item(Some(body), body.renamed.as_ref().map(|_| "renamed")));
            }
        }
        queues.insert(id, queue);
    }
    let until = |epoch: u32, hour: u64| Some(life(&cached.controls, epoch)).filter(|days| *days > 0).map(|days| (hour + u64::from(days) * 24 + 1) * 3600);
    let said = ordered(queues).into_iter().map(|i| {
        let body = i.body.cloned().unwrap_or_default();
        Message {
            id: format!("{} {}{}", i.device, i.seq, if i.body.is_none() { " note" } else { "" }),
            by: i.who.id(),
            name: person(cached, &i.who).0,
            me: i.who == *me,
            at: if i.body.is_some() { body.time } else { i.hour * 3600 },
            text: body.renamed.unwrap_or(body.text),
            quote: body.quote,
            state: (i.who == *me).then_some("sent"),
            note: i.note,
            days: None,
            until: until(i.epoch, i.hour),
        }
    });

    // Notes go between the messages by their time.
    let mut notes = notes(cached, me).into_iter().peekable();
    let mut all = Vec::new();
    for message in said {
        while let Some(note) = notes.next_if(|n| n.at <= message.at) {
            all.push(note);
        }
        all.push(message);
    }
    all.extend(notes);
    let waiting = chat.waiting.iter().filter(|w| w.body.renamed.is_none()).map(|w| Message {
        id: w.body.id.clone(),
        by: me.id(),
        name: person(cached, me).0,
        me: true,
        at: w.body.time,
        text: w.body.text.clone(),
        quote: w.body.quote.clone(),
        state: Some(if w.failed { "failed" } else { "sending" }),
        ..Message::default()
    });
    all.extend(waiting);
    all.split_off(all.len().saturating_sub(MOST))
}

/// Who came and went, and how long messages last, since this person is in.
fn notes(cached: &Cached, me: &Public) -> Vec<Message> {
    let first = cached.controls.iter().rposition(|c| c.member(me).is_none()).map_or(1, |n| n + 1).max(1);
    let mut notes = Vec::new();
    for n in first..cached.controls.len() {
        let (before, now) = (&cached.controls[n - 1], &cached.controls[n]);
        let note = |kind, who: Option<&Public>| Message {
            id: format!("{n} {kind} {}", who.map(Public::id).unwrap_or_default()),
            name: who.map(|who| person(cached, who).0).unwrap_or_default(),
            me: who == Some(me),
            at: now.time,
            note: Some(kind),
            ..Message::default()
        };
        notes.extend(now.members.iter().filter(|m| before.member(&m.who).is_none()).map(|m| note("joined", Some(&m.who))));
        notes.extend(before.members.iter().filter(|m| now.member(&m.who).is_none()).map(|m| note("gone", Some(&m.who))));
        if before.days != now.days {
            notes.push(Message { days: Some(now.days), ..note("days", None) });
        }
    }
    notes
}

impl Engine {
    pub fn view(&self) -> Result<View, Failure> {
        let state = self.store.read()?;
        let slugs: BTreeSet<&String> = state.chats.iter().map(|c| &c.repo).collect();
        for slug in slugs {
            self.refresh(slug, &state)?;
        }
        let me = state.person.as_ref().map(|p| p.signs_as());
        let cache = self.cache();
        let empty = Cached::default();
        let chats = state.chats.iter().filter(|c| c.standing != Standing::Leaving);
        let chats = chats.filter_map(|c| Some(self.chat(&state, c, cache.get(&c.id).unwrap_or(&empty), me.as_ref()?))).collect();
        let elsewhere = if state.turned_down {
            Some("refused")
        } else if !self.elsewhere.lock().unwrap().is_empty() {
            Some("found")
        } else if !state.asking.is_empty() {
            Some("asked")
        } else {
            (!self.apart.lock().unwrap().is_empty()).then_some("apart")
        };
        Ok(View {
            joining: state.repos.values().any(|r| r.join),
            login: state.login,
            profile: state.profile,
            chats,
            invitations: self.found.lock().unwrap().iter().chain(&state.invitations).cloned().collect(),
            elsewhere,
            digits: state.asking.values().find_map(|a| a.digits.clone()),
            asks: state.asked.map(|a| Asks { computer: a.computer, digits: a.digits, refused: a.refused }),
            added: state.added,
        })
    }

    fn chat(&self, state: &State, chat: &Chat, cached: &Cached, me: &Public) -> ChatView {
        let now = self.now();
        let repo = state.repos.get(&chat.repo).cloned().unwrap_or_default();
        let last = cached.now();
        let messages = messages(chat, cached, me);
        let members = last.into_iter().flat_map(|c| &c.members).map(|m| {
            let mine = m.who == *me;
            let (name, tone, picture) = match &state.profile {
                Some(p) if mine => (p.name.clone(), p.tone, p.picture.clone()),
                _ => person(cached, &m.who),
            };
            let devices = || cached.devices.values().filter(|d| d.hello.cert.who == m.who && !d.hello.gone);
            let wrote = messages.iter().filter(|o| o.by == m.who.id() && o.note.is_none()).map(|o| o.at).max();
            let marks = || devices().filter_map(|d| d.here.as_ref());
            // Two minutes for the way and for clocks that differ.
            let marked = marks().any(|h| h.on && (h.time + h.every + 120) * 1000 > now);
            // Marks wait while GitHub's limit is used up, by messages for example.
            let writing = wrote.is_some_and(|at| (at + 120) * 1000 > now && marks().all(|h| h.on || h.time < at));
            let on = marked || writing;
            let hidden = devices().filter_map(|d| d.profile.as_ref()).max_by_key(|p| p.at).is_some_and(|p| !p.online);
            MemberView {
                id: m.who.id(),
                name,
                login: m.login.clone(),
                tone,
                picture,
                computers: devices().filter_map(|d| Some(d.profile.as_ref()?.computer.clone())).collect(),
                me: mine,
                owner: m.owner,
                online: if mine { state.profile.as_ref().is_some_and(|p| p.online) && repo.problem.is_empty() } else { on && !hidden },
                seen: marks().map(|h| h.time).chain(wrote).max().filter(|_| !hidden),
            }
        });
        let members: Vec<MemberView> = members.collect();
        let unread = cached
            .devices
            .iter()
            .filter(|(_, d)| d.hello.cert.who != *me)
            .map(|(id, d)| {
                let read = chat.read.get(id).copied().unwrap_or(0);
                d.letters.range(read + 1..).filter(|(_, r)| r.body.as_ref().is_some_and(|b| b.renamed.is_none())).count()
            })
            .sum();
        let mut used: Vec<u64> = repo.pushes.iter().map(|at| at + PER).filter(|free| *free > now).collect();
        used.sort_unstable();
        ChatView {
            id: chat.id.clone(),
            name: cached.name.clone(),
            repo: chat.repo.clone(),
            days: last.map_or(0, |c| c.days),
            owner: last.and_then(|c| c.member(me)).is_some_and(|m| m.owner),
            standing: match chat.standing {
                Standing::In => "in",
                Standing::Joining => "joining",
                _ => "out",
            },
            by: chat.by.clone(),
            members,
            messages,
            invited: last.map(|c| c.invites.clone()).unwrap_or_default(),
            unread,
            damage: chat.damage.clone(),
            problem: repo.problem.clone(),
            checked: repo.checked,
            limit: PUSHES,
            used,
            next: allowed(&repo, now),
        }
    }

    /// Everything that is there now was read.
    pub fn read(&self, id: &str) -> Result<(), Failure> {
        let last: BTreeMap<String, u64> = {
            let cache = self.cache();
            let Some(cached) = cache.get(id) else { return Ok(()) };
            cached.devices.iter().filter_map(|(id, d)| Some((id.clone(), *d.last()?.0))).collect()
        };
        self.store.with(|state| {
            state.chat(id)?.read = last;
            Ok(())
        })
    }

    /// Changes the profile everywhere. A name that someone else in a chat has is refused.
    pub fn profile(&self, new: Profile) -> Result<(), Failure> {
        let name = new.name.trim().to_owned();
        if name.is_empty() || name.chars().count() > 40 || new.computer.chars().count() > 40 {
            return Err("The name must have 1 to 40 letters.".into());
        }
        if new.picture.len() > 60_000 || !(new.picture.is_empty() || new.picture.starts_with("data:image/jpeg;base64,")) {
            return Err("This picture cannot be used.".into());
        }
        self.identity()?;
        let view = self.view()?;
        let same = |m: &&MemberView| !m.me && m.name.to_lowercase() == name.to_lowercase();
        if let Some((chat, _)) = view.chats.iter().find_map(|c| Some((c, c.members.iter().find(same)?))) {
            return Err(format!("Somebody in {} has this name.", chat.name).into());
        }
        let now = self.now();
        let renamed = view.profile.is_some_and(|p| p.name != name);
        self.store.with(|state| {
            state.profile = Some(Profile { name: name.clone(), at: now, ..new });
            state.chats.iter_mut().for_each(|c| c.introduce = true);
            Ok(())
        })?;
        for chat in view.chats.iter().filter(|c| renamed && c.standing == "in" && c.members.len() > 1) {
            self.write(&chat.id, Body { renamed: Some(name.clone()), ..Body::default() })?;
        }
        Ok(())
    }
}
