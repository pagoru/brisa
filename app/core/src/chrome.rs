//! The installed Chrome that draws the Web Preview, headless. Brisa only starts and stops it: the
//! card talks to it over the DevTools protocol. See docs/preview.md.

use crate::{devtools::Tools, spawn};
use std::{
    collections::BTreeMap,
    fs::File,
    io::{BufRead, BufReader},
    net::{TcpListener, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Stdio},
    sync::{Mutex, mpsc},
    thread,
    time::Duration,
};
use tauri::{Manager, State};

#[derive(Default)]
pub struct Chrome(Mutex<Option<Running>>);

pub struct Running {
    /// Nothing for a browser another Brisa started.
    child: Option<Child>,
    /// The lock that says who closes the browser. The system lets go of it however a Brisa ends, so for a
    /// browser that was left by a crash the next one gets it.
    owner: Option<File>,
    program: PathBuf,
    /// The browser's own DevTools socket.
    socket: String,
    /// Where the profiles are.
    cache: PathBuf,
    /// The hardware acceleration setting it was started with.
    acceleration: String,
    /// Shows its Devtools page. Started when first asked for.
    tools: Option<Tools>,
}

impl Running {
    /// Whether this Brisa closes it.
    fn ours(&self) -> bool {
        self.child.is_some() || self.owner.is_some()
    }

    /// Closes it, unless another Brisa that still runs does.
    fn close(mut self) {
        if let Some(mut child) = self.child.take() {
            return quit(&mut child, &self.socket, &self.cache);
        }
        // That one may be gone since.
        if self.owner.take().or_else(|| own(&self.cache.join("chrome"))).is_some() {
            let asked = close_over_socket(&self.socket);
            log(&self.cache, &format!("quit: a browser left by another Brisa, Browser.close sent: {asked}"));
            for _ in 0..if asked { 100 } else { 0 } {
                if !listening(&self.socket) {
                    break;
                }
                thread::sleep(Duration::from_millis(100));
            }
        }
    }
}

/// The browser this Brisa started. Not waited for while it starts, which takes seconds.
pub fn process(chrome: &Chrome) -> Option<u32> {
    Some(chrome.0.try_lock().ok()?.as_ref()?.child.as_ref()?.id())
}

/// Takes the lock on the browser of `profile`, if no other Brisa has it.
fn own(profile: &Path) -> Option<File> {
    let lock = File::create(profile.join("brisa-owner.lock")).ok()?;
    // A program that is being started can hold a lock of the Brisa that starts it for an instant.
    (0..4)
        .any(|turn| {
            if turn > 0 {
                thread::sleep(Duration::from_millis(25));
            }
            lock.try_lock().is_ok()
        })
        .then_some(lock)
}

/// The first Chrome, Chromium or Edge found.
#[cfg(target_os = "macos")]
fn find() -> Option<PathBuf> {
    let apps = [
        "Google Chrome.app/Contents/MacOS/Google Chrome",
        "Chromium.app/Contents/MacOS/Chromium",
        "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ];
    let home = std::env::var_os("HOME").map(|home| Path::new(&home).join("Applications"));
    let folders = [Some(PathBuf::from("/Applications")), home];
    apps.iter()
        .flat_map(|app| folders.iter().flatten().map(move |folder| folder.join(app)))
        .find(|path| path.is_file())
}

#[cfg(windows)]
fn find() -> Option<PathBuf> {
    let apps = [
        r"Google\Chrome\Application\chrome.exe",
        r"Chromium\Application\chrome.exe",
        r"Microsoft\Edge\Application\msedge.exe",
    ];
    let folders = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"].map(std::env::var_os);
    apps.iter()
        .flat_map(|app| {
            folders
                .iter()
                .flatten()
                .map(move |folder| Path::new(folder).join(app))
        })
        .find(|path| path.is_file())
}

#[cfg(not(any(target_os = "macos", windows)))]
fn find() -> Option<PathBuf> {
    let names = [
        "google-chrome",
        "google-chrome-stable",
        "chromium",
        "chromium-browser",
        "microsoft-edge",
        "microsoft-edge-stable",
    ];
    let path = spawn::var("PATH")?;
    names
        .iter()
        .flat_map(|name| std::env::split_paths(&path).map(move |folder| folder.join(name)))
        .find(|path| path.is_file())
}

/// Only Brisa's own window, and the DevTools page of this browser, may open its sockets.
fn origins(port: u16) -> String {
    let mut origins = format!("tauri://localhost,http://tauri.localhost,http://127.0.0.1:{port}");
    if cfg!(debug_assertions) {
        origins.push_str(",http://localhost:1420");
    }
    origins
}

/// Flags for the `preview.hardwareAcceleration` setting. `auto` adds none: Chrome uses the GPU when it
/// can. `on` also skips its GPU blocklist. `off` draws in software.
fn gpu_flags(acceleration: &str) -> Vec<&'static str> {
    match acceleration {
        "off" => vec!["--disable-gpu"],
        "on" => vec![
            "--ignore-gpu-blocklist",
            "--enable-gpu-rasterization",
            "--enable-zero-copy",
        ],
        _ => vec![],
    }
}

/// The screencast takes its pictures at the browser's own scale, not at the one a page emulates:
/// without this they are half size on a Retina screen and only the still picture is sharp. The
/// sharpest screen counts; on the others Chrome scales the frames down.
fn scale_flag(screens: impl IntoIterator<Item = f64>) -> Option<String> {
    let sharpest = screens.into_iter().fold(1.0, f64::max);
    (sharpest > 1.0).then(|| format!("--force-device-scale-factor={sharpest}"))
}

/// Starts it and waits for its socket. Nothing when it ends first, as it does when another one
/// already holds the profile.
fn launch(
    program: &Path,
    profile: &Path,
    acceleration: &str,
    scale: Option<&str>,
) -> Option<(Child, String)> {
    let port = TcpListener::bind("127.0.0.1:0")
        .ok()?
        .local_addr()
        .ok()?
        .port();
    let mut child = spawn::command(program)
        .args([
            "--headless=new",
            "--no-first-run",
            "--no-default-browser-check",
            // Chrome draws moving content from coarse low-resolution tiles until the sharp ones are ready, and the screencast
            // captures them: pages looked blurry for a moment after navigating.
            "--disable-low-res-tiling",
        ])
        .args(gpu_flags(acceleration))
        .args(scale)
        .arg(format!("--remote-debugging-port={port}"))
        .arg(format!("--remote-allow-origins={}", origins(port)))
        .arg(format!("--user-data-dir={}", profile.display()))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .ok()?;
    let errors = BufReader::new(child.stderr.take()?);
    let (send, receive) = mpsc::channel();
    // Read to the end, or a full pipe would stop the browser.
    thread::spawn(move || {
        for line in errors.split(b'\n').map_while(Result::ok) {
            if let Some(socket) = socket_in(&String::from_utf8_lossy(&line)) {
                let _ = send.send(socket);
            }
        }
    });
    match receive.recv_timeout(Duration::from_secs(15)) {
        Ok(socket) => Some((child, socket)),
        Err(_) => {
            let _ = child.kill();
            let _ = child.wait();
            None
        }
    }
}

fn socket_in(line: &str) -> Option<String> {
    line.trim()
        .strip_prefix("DevTools listening on ")
        .map(str::to_owned)
}

/// Where a socket listens, as `host:port`.
fn address_of(socket: &str) -> Option<&str> {
    socket.strip_prefix("ws://")?.split('/').next()
}

fn listening(socket: &str) -> bool {
    address_of(socket).is_some_and(|address| TcpStream::connect(address).is_ok())
}

/// The socket of the preview browser, started if it is not running. Nothing when none is installed.
#[tauri::command(async)]
pub fn chrome_start(
    app: tauri::AppHandle,
    chrome: State<Chrome>,
    acceleration: String,
) -> Result<Option<String>, String> {
    // Asked before locking: the answer comes from the main thread, which locks this too as it quits.
    let screens = app.available_monitors().unwrap_or_default();
    let scale = scale_flag(screens.iter().map(|screen| screen.scale_factor()));
    let mut running = chrome.0.lock().map_err(|e| e.to_string())?;
    if let Some(it) = running.as_ref() {
        // The browser of another Brisa cannot be restarted, so it is used as it is.
        if listening(&it.socket) && (it.acceleration == acceleration || !it.ours()) {
            return Ok(Some(it.socket.clone()));
        }
    }
    if let Some(gone) = running.take() {
        gone.close();
    }
    let Some(program) = find() else {
        return Ok(None);
    };
    let cache = profile_root(&app)?;
    // One profile, so that cookies and storage are kept. Only one browser can hold it: a second
    // Brisa, or one started after a crash, uses the browser that already does.
    let profile = cache.join("chrome");
    keep_session_cookies(&profile);
    let note = profile.join("brisa-socket");
    let (child, socket) = match launch(&program, &profile, &acceleration, scale.as_deref()) {
        Some((child, socket)) => {
            let _ = std::fs::write(&note, &socket);
            (Some(child), socket)
        }
        None => {
            let socket = std::fs::read_to_string(&note)
                .ok()
                .filter(|socket| listening(socket))
                .ok_or_else(|| format!("{} did not start", program.display()))?;
            (None, socket)
        }
    };
    log(
        &cache,
        &format!(
            "start: {} {}",
            program.display(),
            if child.is_some() {
                "launched"
            } else {
                "reusing a running browser"
            }
        ),
    );
    *running = Some(Running {
        child,
        owner: own(&profile),
        program,
        socket: socket.clone(),
        cache,
        acceleration,
        tools: None,
    });
    Ok(Some(socket))
}

/// Where the profile lives: the app data folder, which the system does not clean like a cache.
/// A profile left in the old cache folder is moved there once.
fn profile_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    if let Ok(old) = app.path().app_cache_dir() {
        let (from, to) = (old.join("chrome"), data.join("chrome"));
        if from.is_dir() && !to.exists() && std::fs::create_dir_all(&data).is_ok() {
            let _ = std::fs::rename(from, to);
        }
    }
    Ok(data)
}

/// Chrome drops cookies without an expiry date when it quits, unless it is set to continue where
/// it left off. Sets that in the profile, keeping what else is there.
fn keep_session_cookies(profile: &Path) {
    let file = profile.join("Default").join("Preferences");
    let mut json = std::fs::read_to_string(&file)
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .filter(serde_json::Value::is_object)
        .unwrap_or_else(|| serde_json::json!({}));
    if json["session"]["restore_on_startup"] == 1 {
        return;
    }
    json["session"]["restore_on_startup"] = 1.into();
    if std::fs::create_dir_all(file.parent().unwrap_or(profile)).is_ok() {
        let _ = std::fs::write(&file, json.to_string());
    }
}

/// Forgets cookies and storage of every previewed site: stops the browser and deletes its profile.
/// The next preview starts a fresh one.
#[tauri::command(async)]
pub fn chrome_clear(app: tauri::AppHandle, chrome: State<Chrome>) -> Result<(), String> {
    let mut running = chrome.0.lock().map_err(|e| e.to_string())?;
    if running.as_ref().is_some_and(|it| !it.ours()) {
        return Err("Another Brisa window runs the preview browser. Quit it first.".into());
    }
    if let Some(gone) = running.take() {
        gone.close();
    }
    let profile = profile_root(&app)?.join("chrome");
    if profile.exists() {
        std::fs::remove_dir_all(&profile).map_err(|e| e.to_string())?;
    }
    let _ = std::fs::remove_file(store_file(&app)?);
    Ok(())
}

/// A line in `preview-storage.log` (app data folder), so the Storage debug line in Settings > Preview
/// can say what happened at the last start and quit. Trimmed when it grows.
fn log(folder: &Path, line: &str) {
    use std::io::Write;
    let file = folder.join("preview-storage.log");
    if std::fs::metadata(&file).is_ok_and(|m| m.len() > 32_000) {
        let _ = std::fs::remove_file(&file);
    }
    let _ = std::fs::create_dir_all(folder);
    let time = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    if let Ok(mut out) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(file)
    {
        let _ = writeln!(out, "{time} {line}");
    }
}

/// What Settings > Preview shows: where the profile and the copy are, whether Chrome runs, and the log.
#[tauri::command(async)]
pub fn preview_debug(
    app: tauri::AppHandle,
    chrome: State<Chrome>,
) -> Result<serde_json::Value, String> {
    let data = profile_root(&app)?;
    let age = |file: &Path| {
        std::fs::metadata(file)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .map(|d| d.as_secs())
    };
    let store = data.join("preview-store.json");
    let sites = read_store(&store)
        .iter()
        .map(|(key, value)| {
            let count = serde_json::from_str::<serde_json::Value>(value)
                .map(|v| {
                    v.as_object()
                        .map_or(v.as_array().map_or(0, Vec::len), serde_json::Map::len)
                })
                .unwrap_or(0);
            serde_json::json!([key, count])
        })
        .collect::<Vec<_>>();
    let running = chrome.0.lock().map_err(|e| e.to_string())?;
    let log_text = std::fs::read_to_string(data.join("preview-storage.log")).unwrap_or_default();
    let lines: Vec<&str> = log_text.lines().rev().take(8).collect();
    Ok(serde_json::json!({
        "profile": data.join("chrome").display().to_string(),
        "store": store.display().to_string(),
        "storeAge": age(&store),
        "storeExists": store.is_file(),
        "sites": sites,
        "browser": running.as_ref().map(|it| if it.child.is_some() { "started by this Brisa" } else { "started by another Brisa" }),
        "log": lines.into_iter().rev().collect::<Vec<_>>(),
    }))
}

/// Its name in the app data folder.
pub const STORE: &str = "preview-store.json";

fn store_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(profile_root(app)?.join(STORE))
}

/// Our own copy of the previewed sites' localStorage and cookies, kept apart from Chrome's profile.
/// Chrome only writes those lazily, so a hard kill can lose them. See docs/preview-chrome.md.
#[derive(Default)]
pub struct Store(Mutex<()>);

fn read_store(file: &Path) -> BTreeMap<String, String> {
    std::fs::read_to_string(file)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn write_store(file: &Path, map: &BTreeMap<String, String>) -> Result<(), String> {
    if let Some(folder) = file.parent() {
        std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    }
    // Write beside it and rename, so a kill never leaves a half written file.
    let temp = file.with_extension("tmp");
    std::fs::write(
        &temp,
        serde_json::to_string(map).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    std::fs::rename(temp, file).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn preview_store_get(
    app: tauri::AppHandle,
    store: State<Store>,
) -> Result<BTreeMap<String, String>, String> {
    let _lock = store.0.lock().map_err(|e| e.to_string())?;
    Ok(read_store(&store_file(&app)?))
}

/// Sets one entry, or removes it when `value` is nothing.
#[tauri::command(async)]
pub fn preview_store_set(
    app: tauri::AppHandle,
    store: State<Store>,
    key: String,
    value: Option<String>,
) -> Result<(), String> {
    let _lock = store.0.lock().map_err(|e| e.to_string())?;
    let file = store_file(&app)?;
    let mut map = read_store(&file);
    match value {
        Some(value) => map.insert(key, value),
        None => map.remove(&key),
    };
    write_store(&file, &map)
}

/// The address of Chrome's DevTools for one preview page, to show in a card.
#[tauri::command(async)]
pub fn chrome_devtools(chrome: State<Chrome>, page: String) -> Result<String, String> {
    let mut running = chrome.0.lock().map_err(|e| e.to_string())?;
    let it = running.as_mut().ok_or("Chrome is not running")?;
    if it.tools.is_none() {
        let address = address_of(&it.socket).ok_or("Unknown socket")?;
        it.tools = Some(Tools::start(address).map_err(|e| e.to_string())?);
    }
    Ok(it.tools.as_ref().ok_or("No Devtools")?.url(&page))
}

/// Makes Chrome's DevTools page work in the system's web view, in any window: the script only acts on that page.
pub fn devtools_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("devtools-page")
        .js_init_script_on_all_frames(include_str!("devtools.js"))
        .build()
}

/// Asks the browser to close over its DevTools socket (`Browser.close`), with a minimal WebSocket
/// client: one handshake and one masked text frame. Unlike a signal, this makes headless Chrome
/// write localStorage and cookies to the profile; a SIGTERM ends it without writing them.
fn close_over_socket(socket: &str) -> bool {
    use std::io::{Read, Write};
    let Some(address) = address_of(socket) else {
        return false;
    };
    let path = &socket["ws://".len() + address.len()..];
    let Ok(mut stream) = TcpStream::connect(address) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let request = format!(
        "GET {path} HTTP/1.1\r\nHost: {address}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: YnJpc2EtcHJldmlldy1jbG9zZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"
    );
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        if stream.read_exact(&mut byte).is_err() || head.len() > 8192 {
            return false;
        }
        head.push(byte[0]);
    }
    if !head.starts_with(b"HTTP/1.1 101") {
        return false;
    }
    let message = br#"{"id":1,"method":"Browser.close"}"#;
    let mask = [0x42u8, 0x72, 0x69, 0x73];
    let mut frame = vec![0x81, 0x80 | message.len() as u8];
    frame.extend_from_slice(&mask);
    frame.extend(message.iter().enumerate().map(|(i, b)| b ^ mask[i % 4]));
    stream.write_all(&frame).is_ok()
}

fn wait_for(child: &mut Child, tenths: u32) -> bool {
    for _ in 0..tenths {
        if child.try_wait().ok().flatten().is_some() {
            return true;
        }
        thread::sleep(Duration::from_millis(100));
    }
    false
}

/// Asks it to close, so that cookies and storage are written, and ends it if it takes too long.
fn quit(child: &mut Child, socket: &str, folder: &Path) {
    let asked = close_over_socket(socket);
    log(folder, &format!("quit: Browser.close sent: {asked}"));
    if asked && wait_for(child, 100) {
        log(folder, "quit: closed cleanly");
        return;
    }
    log(
        folder,
        "quit: did not close in time, sending a signal (storage may be lost)",
    );
    #[cfg(unix)]
    {
        let _ = std::process::Command::new("kill")
            .args(["-TERM", &child.id().to_string()])
            .status();
        if wait_for(child, 30) {
            return;
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Notes in the storage log that Brisa is quitting, so a missing "quit" line shows the exit never ran.
pub fn note_exit(app: &tauri::AppHandle) {
    if let Ok(data) = app.path().app_data_dir() {
        log(&data, "exit: Brisa is quitting");
    }
}

/// The preview was turned off. A browser that another Brisa window started is stopped by that one.
#[tauri::command(async)]
pub fn chrome_stop(chrome: State<Chrome>) {
    stop(&chrome);
}

/// Called as Brisa quits, and when the preview is turned off.
pub fn stop(chrome: &Chrome) {
    let running = chrome.0.lock().ok().and_then(|mut running| running.take());
    if let Some(it) = running {
        it.close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_brisa_owns_the_browser_until_it_ends() {
        let profile = std::env::temp_dir().join(format!("brisa-owner-{}", std::process::id()));
        std::fs::create_dir_all(&profile).unwrap();
        let first = own(&profile).unwrap();
        assert!(own(&profile).is_none());
        drop(first);
        assert!(own(&profile).is_some());
        std::fs::remove_dir_all(&profile).unwrap();
    }

    #[test]
    fn store_keeps_entries_across_reads() {
        let file = std::env::temp_dir().join(format!("brisa-store-{}.json", std::process::id()));
        assert!(read_store(&file).is_empty());
        let mut map = BTreeMap::new();
        map.insert(
            "http://localhost:3000".to_string(),
            r#"{"a":"1"}"#.to_string(),
        );
        write_store(&file, &map).unwrap();
        assert_eq!(read_store(&file), map);
        let _ = std::fs::remove_file(&file);
    }

    #[test]
    fn maps_acceleration_to_flags() {
        assert!(gpu_flags("auto").is_empty());
        assert_eq!(gpu_flags("off"), ["--disable-gpu"]);
        assert!(gpu_flags("on").contains(&"--ignore-gpu-blocklist"));
    }

    #[test]
    fn forces_the_scale_of_the_sharpest_screen() {
        assert_eq!(scale_flag([]), None);
        assert_eq!(scale_flag([1.0]), None);
        assert_eq!(
            scale_flag([1.0, 2.0]).as_deref(),
            Some("--force-device-scale-factor=2")
        );
        assert_eq!(
            scale_flag([1.5]).as_deref(),
            Some("--force-device-scale-factor=1.5")
        );
    }

    #[test]
    fn reads_the_socket_from_what_chrome_prints() {
        let line = "DevTools listening on ws://127.0.0.1:9222/devtools/browser/abc\r";
        assert_eq!(
            socket_in(line).as_deref(),
            Some("ws://127.0.0.1:9222/devtools/browser/abc")
        );
        assert_eq!(socket_in("[1:2:ERROR] something else"), None);
        assert_eq!(
            address_of("ws://127.0.0.1:9222/devtools/browser/abc"),
            Some("127.0.0.1:9222")
        );
    }
}
