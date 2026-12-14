//! Discord Rich Presence ("Playing Brisa"): how long Brisa has been open, the project and the card in
//! front. It talks only to the Discord app on this computer, over its local socket, and does nothing
//! when Discord is not running or `APP_ID` is not set. See docs/discord.md.
use discord_rich_presence::{DiscordIpc, DiscordIpcClient, activity};
use std::{
    sync::{Mutex, mpsc},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::State;

/// The Application ID of the "Brisa" app in the Discord developer portal. Replace it, see docs/discord.md.
const APP_ID: &str = "REPLACE_WITH_DISCORD_APPLICATION_ID";

/// Discord accepts about one update per 15 seconds.
const EVERY: Duration = Duration::from_secs(15);
const RETRY_FIRST: Duration = Duration::from_secs(5);
const RETRY_LAST: Duration = Duration::from_secs(300);

/// Names of the small images uploaded to the Discord app.
const SMALL: [&str; 4] = ["code", "git", "preview", "terminal"];

#[derive(serde::Deserialize, Clone, PartialEq)]
pub struct Presence {
    /// The project, left out when the user hides it.
    project: Option<String>,
    /// Name of the card in front.
    card: String,
    /// `code`, `git`, `preview` or `terminal`, anything else shows no small image.
    kind: String,
}

#[derive(Default)]
pub struct Sender(Mutex<Option<mpsc::Sender<Option<Presence>>>>);

/// `None` clears the presence (turned off, or no project in front).
#[tauri::command]
pub fn presence_set(presence: Option<Presence>, state: State<Sender>) {
    if APP_ID.is_empty() || !APP_ID.bytes().all(|b| b.is_ascii_digit()) {
        return;
    }
    let mut sender = state.0.lock().unwrap();
    let sender = sender.get_or_insert_with(|| {
        let (tx, rx) = mpsc::channel();
        let started = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64);
        let _ = std::thread::Builder::new().name("presence".into()).spawn(move || run(rx, started));
        tx
    });
    let _ = sender.send(presence);
}

fn activity<'a>(p: &'a Presence, started: i64) -> activity::Activity<'a> {
    let mut assets = activity::Assets::new().large_image("brisa").large_text("Brisa");
    if SMALL.contains(&p.kind.as_str()) {
        assets = assets.small_image(&p.kind).small_text(&p.card);
    }
    let mut a = activity::Activity::new()
        .state(&p.card)
        .assets(assets)
        .timestamps(activity::Timestamps::new().start(started));
    if let Some(project) = &p.project {
        a = a.details(project);
    }
    a
}

/// One thread, asleep until something changes. Updates go out at most every 15 seconds (the newest
/// one wins) and a missing Discord is tried again after 5 seconds, then less and less often.
fn run(rx: mpsc::Receiver<Option<Presence>>, started: i64) {
    let mut client: Option<DiscordIpcClient> = None;
    let mut wanted: Option<Presence> = None;
    let mut shown: Option<Presence> = None;
    let mut dirty = false;
    let mut last = Instant::now() - EVERY;
    let mut retry_at = Instant::now();
    let mut retry = RETRY_FIRST;
    loop {
        let now = Instant::now();
        let wake = if !dirty {
            None
        } else if client.is_some() {
            Some(last + EVERY)
        } else {
            Some(retry_at)
        };
        let message = match wake {
            None => rx.recv().map_err(|_| ()),
            Some(at) => match rx.recv_timeout(at.saturating_duration_since(now)) {
                Ok(m) => Ok(m),
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    send(&mut client, &wanted, &mut shown, &mut dirty, &mut last, &mut retry_at, &mut retry, started);
                    continue;
                }
                Err(_) => Err(()),
            },
        };
        let Ok(message) = message else { break };
        dirty = message != shown;
        wanted = message;
        // Clearing is not rate limited like an update, but waits its turn the same way: simple and rare.
    }
    if let Some(mut c) = client {
        let _ = c.close();
    }
}

#[allow(clippy::too_many_arguments)]
fn send(
    client: &mut Option<DiscordIpcClient>,
    wanted: &Option<Presence>,
    shown: &mut Option<Presence>,
    dirty: &mut bool,
    last: &mut Instant,
    retry_at: &mut Instant,
    retry: &mut Duration,
    started: i64,
) {
    if client.is_none() {
        // Nothing to clear without a connection.
        if wanted.is_none() {
            *shown = None;
            *dirty = false;
            return;
        }
        let mut c = DiscordIpcClient::new(APP_ID);
        if c.connect().is_err() {
            *retry_at = Instant::now() + *retry;
            *retry = (*retry * 2).min(RETRY_LAST);
            return;
        }
        *retry = RETRY_FIRST;
        *client = Some(c);
    }
    let c = client.as_mut().unwrap();
    let result = match wanted {
        Some(p) => c.set_activity(activity(p, started)),
        None => c.clear_activity(),
    };
    match result {
        Ok(()) => {
            *shown = wanted.clone();
            *dirty = false;
            *last = Instant::now();
        }
        Err(_) => {
            // Discord quit or restarted: connect again later.
            *client = None;
            *retry_at = Instant::now() + *retry;
        }
    }
}
