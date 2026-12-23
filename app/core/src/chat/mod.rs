//! Encrypted chat between people who use Brisa, carried by the branches of a private GitHub repository. See docs/chat.md
//! and docs/chat-protocol.md.

mod cache;
mod crypto;
mod engine;
mod hub;
mod link;
mod repo;
mod state;
#[cfg(test)]
mod tests;
mod view;
mod wire;

use engine::{Engine, repo_key};
use serde::{Deserialize, Serialize};
use state::{Change, Invited, Standing, State, Store};
use std::{
    fs,
    sync::{
        Arc, Condvar, Mutex, OnceLock,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant, SystemTime},
};
use tauri::{AppHandle, Emitter, Manager};
use view::View;
use wire::{Body, Profile, Quote};

/// Why something did not work, so that the card can offer what to do about it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Failure {
    Message { message: String },
    /// Brisa's encrypted file for secrets is closed, or does not exist yet.
    Vault { exists: bool },
}

impl From<String> for Failure {
    fn from(message: String) -> Self {
        Self::Message { message }
    }
}

impl From<&str> for Failure {
    fn from(message: &str) -> Self {
        message.to_owned().into()
    }
}

impl From<crate::vault::Error> for Failure {
    fn from(e: crate::vault::Error) -> Self {
        match e {
            crate::vault::Error::Locked { exists } => Self::Vault { exists },
            crate::vault::Error::Message(message) => message.into(),
        }
    }
}

type Result<T> = std::result::Result<T, Failure>;

const LONGEST_TEXT: usize = 32 * 1024;
const LONGEST_CODE: usize = 64 * 1024;
/// Touched while someone looks at the card, in any window.
const EYE: &str = "eye";
/// KiB for the password of the keys file.
const MEMORY: u32 = 64 * 1024;

struct Running {
    engine: Engine,
    on: AtomicBool,
    /// The chats could not be opened. Asking again by itself could show the system's question about the keychain each second.
    closed: AtomicBool,
    /// Something to do before the next tick.
    nudge: (Mutex<bool>, Condvar),
    /// Held by every window that has the chat on, to know which one is the last.
    open: Mutex<Option<fs::File>>,
}

#[derive(Default)]
pub struct Chats(OnceLock<Arc<Running>>);

fn running(app: &AppHandle) -> Result<Arc<Running>> {
    let chats = app.state::<Chats>();
    if let Some(running) = chats.0.get() {
        return Ok(running.clone());
    }
    let folder = app.path().app_data_dir().map_err(|e| e.to_string())?.join("chat");
    let engine = Engine::new(folder.clone(), Store::new(folder, Box::new(state::System)), Box::new(hub::Github));
    Ok(chats
        .0
        .get_or_init(|| {
            let running = Arc::new(Running { engine, on: AtomicBool::new(false), closed: AtomicBool::new(false), nudge: Default::default(), open: Mutex::default() });
            let (worker, app) = (running.clone(), app.clone());
            let _ = std::thread::Builder::new().name("chat".into()).spawn(move || work(&worker, &app));
            running
        })
        .clone())
}

/// Milliseconds between two checks of a repository.
fn every(repo: &state::Repo, looking: bool, linking: bool, now: u64) -> u64 {
    let calm = match (looking, linking) {
        (_, true) => 5_000,
        (true, _) if repo.lively + 120_000 > now => 5_000,
        (true, _) => 15_000,
        _ => 60_000,
    };
    (calm << repo.failures.min(6)).min(300_000.max(calm))
}

impl Running {
    fn looking(&self) -> bool {
        let seen = fs::metadata(self.engine.folder().join(EYE)).and_then(|m| m.modified());
        seen.is_ok_and(|at| SystemTime::now().duration_since(at).is_ok_and(|ago| ago < Duration::from_secs(25)))
    }

    fn opened(&self) {
        if self.closed.swap(false, Ordering::Relaxed) {
            self.wake();
        }
    }

    fn wake(&self) {
        *self.nudge.0.lock().unwrap() = true;
        self.nudge.1.notify_all();
    }

    fn due(&self, state: &State, slug: &str) -> bool {
        let now = self.engine.now();
        let Some(repo) = state.repos.get(slug) else { return false };
        let linking = Engine::expects(state, slug, now);
        let ours = || state.chats.iter().filter(|c| c.repo == slug);
        if !state.asking.contains_key(slug) && !state.withdrawn.iter().any(|(of, _)| of == slug) && !repo.join && !ours().any(|c| c.standing != Standing::Out) {
            return false;
        }
        let writes = ours().any(|c| c.waiting.iter().any(|w| !w.failed) || c.introduce && c.standing == Standing::In);
        writes && repo.failures == 0 && engine::allowed(repo, now) <= now || repo.checked + every(repo, self.looking(), linking, now) <= now || repo.checked > now
    }
}

/// Every window runs one of these. They share the work through the files: whoever comes first does it.
fn work(running: &Running, app: &AppHandle) {
    let engine = &running.engine;
    let mut stamp = None;
    let mut state = State::default();
    let mut expired: Option<Instant> = None;
    let mut asked: Option<Instant> = None;
    loop {
        {
            let mut nudged = running.nudge.0.lock().unwrap();
            if !*nudged {
                nudged = running.nudge.1.wait_timeout(nudged, Duration::from_secs(1)).unwrap().0;
            }
            *nudged = false;
        }
        if !running.on.load(Ordering::Relaxed) || running.closed.load(Ordering::Relaxed) {
            continue;
        }
        if engine.store.stamp() != stamp {
            let found = engine.store.stamp();
            let Ok(now) = engine.store.read() else {
                // Goes on once the card could open them.
                running.closed.store(true, Ordering::Relaxed);
                continue;
            };
            (stamp, state) = (found, now);
            let _ = app.emit("chat-changed", ());
        }
        if !state.chats.is_empty() && expired.is_none_or(|at| at.elapsed() > Duration::from_secs(60)) {
            expired = Some(Instant::now());
            let _ = engine.expire();
        }
        let patience = Duration::from_secs(if running.looking() { 30 } else { 600 });
        if asked.is_none_or(|at| at.elapsed() > patience) {
            asked = Some(Instant::now());
            if engine.invitations().unwrap_or(false) {
                let _ = app.emit("chat-changed", ());
            }
        }
        let slugs: Vec<String> = state.repos.keys().filter(|slug| running.due(&state, slug)).cloned().collect();
        for slug in slugs {
            let Ok(Some(_alone)) = engine.store.alone_now(&repo_key(&slug)) else { continue };
            // Another window may have done it meanwhile.
            if engine.store.read().is_ok_and(|state| running.due(&state, &slug)) {
                let _ = engine.sync_alone(&slug);
            }
        }
    }
}

/// Off the threads that answer the window: it waits for git and GitHub.
async fn with<T: Send + 'static>(app: AppHandle, work: impl FnOnce(&Running) -> Result<T> + Send + 'static) -> Result<T> {
    let running = running(&app)?;
    let done = tauri::async_runtime::spawn_blocking(move || {
        let done = work(&running);
        if done.is_ok() {
            running.opened();
        }
        running.wake();
        done
    });
    done.await.map_err(|e| e.to_string())?
}

/// Turns the chat on or off, as the setting says. Off does nothing at all: no checks and no online mark.
#[tauri::command]
pub async fn chat_enable(app: AppHandle, on: bool) -> Result<()> {
    if !on && app.state::<Chats>().0.get().is_none() {
        return Ok(());
    }
    with(app, move |running| {
        if running.on.swap(on, Ordering::Relaxed) == on {
            return Ok(());
        }
        if on {
            let file = running.engine.store.lock_file("open")?;
            let _ = file.lock_shared();
            *running.open.lock().unwrap() = Some(file);
        } else {
            running.close();
        }
        Ok(())
    })
    .await
}

impl Running {
    /// The last window says goodbye.
    fn close(&self) {
        if self.open.lock().unwrap().take().is_none() {
            return;
        }
        if let Ok(Some(_last)) = self.engine.store.alone_now("open") {
            let _ = self.engine.goodbye();
        }
    }
}

pub fn exit(app: &AppHandle) {
    if let Some(running) = app.state::<Chats>().0.get() {
        running.close();
    }
}

#[tauri::command]
pub async fn chat_view(app: AppHandle) -> Result<View> {
    let running = running(&app)?;
    tauri::async_runtime::spawn_blocking(move || running.engine.view().inspect(|_| running.opened())).await.map_err(|e| e.to_string())?
}

/// Someone is looking at the card.
#[tauri::command]
pub async fn chat_look(app: AppHandle) -> Result<()> {
    let running = running(&app)?;
    let folder = running.engine.folder();
    fs::create_dir_all(folder).and_then(|_| fs::write(folder.join(EYE), "")).map_err(|e| e.to_string().into())
}

/// What the card can ask for.
#[derive(Deserialize)]
#[serde(tag = "do", rename_all = "camelCase")]
pub enum Action {
    Send { chat: String, text: String, quote: Option<Quote> },
    Retry { chat: String },
    Read { chat: String },
    /// Checks a repository that was picked for a new chat.
    Suits { repo: String },
    Create { name: String, repo: Option<String>, days: u32 },
    Invite { chat: String, login: String },
    Uninvite { chat: String, login: String },
    Remove { chat: String, id: String },
    Days { chat: String, days: u32 },
    Leave { chat: String },
    Answer { invitation: Invited, accept: bool },
    Profile { profile: Profile },
    Dismiss { chat: String },
    /// The chats of this account from its other computers.
    FetchMine,
    /// Goes on without them.
    GoApart,
    /// The other computer shows the same number.
    GiveChats,
    RefuseChats,
    /// What was said after that was read.
    Refused,
    /// The note about added computers was read.
    Added,
    SaveKeys { path: String, password: String },
    OpenKeys { path: String, password: String },
}

/// Answers the id of a new chat, or nothing.
#[tauri::command]
pub async fn chat_do(app: AppHandle, action: Action) -> Result<Option<String>> {
    with(app, move |running| act(&running.engine, action)).await
}

fn act(engine: &Engine, action: Action) -> Result<Option<String>> {
    let repo_of = |chat: &str| -> Result<String> { Ok(engine.store.read()?.chat(chat)?.repo.clone()) };
    match action {
        Action::Send { chat, text, quote } => {
            if text.len() > LONGEST_TEXT || quote.as_ref().is_some_and(|q| q.code.len() > LONGEST_CODE) {
                return Err("This is too long for a message.".into());
            }
            if text.is_empty() && quote.is_none() {
                return Ok(None);
            }
            engine.write(&chat, Body { text, quote, ..Body::default() })?;
        }
        Action::Retry { chat } => {
            engine.store.with(|state| {
                state.chat(&chat)?.waiting.iter_mut().for_each(|w| w.failed = false);
                Ok(())
            })?;
            engine.sync(&repo_of(&chat)?)?;
        }
        Action::Read { chat } => engine.read(&chat)?,
        Action::Suits { repo } => engine.suits(&repo, false)?,
        Action::Create { name, repo, days } => {
            let name = name.trim();
            if name.is_empty() || name.chars().count() > 60 || days > 365 {
                return Err("The name must have 1 to 60 letters.".into());
            }
            return engine.create(name, repo.as_deref(), days).map(Some);
        }
        Action::Invite { chat, login } => {
            if !hub::is_login(&login) {
                return Err("This is not a GitHub username.".into());
            }
            engine.hub.invite(&repo_of(&chat)?, &login)?;
            engine.change(&chat, Change::Invite(login))?;
        }
        Action::Uninvite { chat, login } => {
            engine.change(&chat, Change::Uninvite(login.clone()))?;
            engine.close_door(&repo_of(&chat)?, &login)?;
        }
        Action::Remove { chat, id } => {
            let login = engine.view()?.chats.into_iter().find(|c| c.id == chat).and_then(|c| c.members.into_iter().find(|m| m.id == id && !m.me)).map(|m| m.login);
            let login = login.ok_or("This person is not in the chat anymore.")?;
            // The new key first: the access is worth less without it.
            engine.change(&chat, Change::Remove(id))?;
            engine.close_door(&repo_of(&chat)?, &login)?;
        }
        Action::Days { chat, days } => engine.change(&chat, Change::Days(days.min(365)))?,
        Action::Leave { chat } => engine.leave(&chat)?,
        Action::Answer { invitation, accept } => engine.answer(&invitation, accept)?,
        Action::Profile { profile } => engine.profile(profile)?,
        Action::Dismiss { chat } => engine.store.with(|state| {
            state.chat(&chat)?.damage = None;
            Ok(())
        })?,
        Action::FetchMine => engine.fetch_mine()?,
        Action::GoApart => engine.go_apart()?,
        Action::GiveChats => engine.confirm()?,
        Action::RefuseChats => engine.refuse()?,
        Action::Refused => engine.store.with(|state| {
            state.asked.take_if(|a| a.refused);
            Ok(())
        })?,
        Action::Added => engine.store.with(|state| {
            state.added.clear();
            Ok(())
        })?,
        Action::SaveKeys { path, password } => {
            if password.chars().count() < 12 {
                return Err("The password needs 12 characters or more.".into());
            }
            let text = engine.export(&password, MEMORY)?;
            let mut options = fs::OpenOptions::new();
            options.write(true).create(true).truncate(true);
            #[cfg(unix)]
            std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
            options.open(&path).and_then(|mut file| std::io::Write::write_all(&mut file, text.as_bytes())).map_err(|e| format!("{path}: {e}"))?;
        }
        Action::OpenKeys { path, password } => {
            let text = fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))?;
            engine.import(&text, &password)?;
        }
    }
    Ok(None)
}
