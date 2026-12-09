//! The installed Chrome that draws the Web Preview, headless. Brisa only starts and stops it: the
//! card talks to it over the DevTools protocol. See docs/preview.md.

use crate::spawn;
use std::{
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
    /// Nothing for a browser another Brisa started: that one stops it.
    child: Option<Child>,
    program: PathBuf,
    /// The browser's own DevTools socket.
    socket: String,
    /// Where the profiles are.
    cache: PathBuf,
    /// The hardware acceleration setting it was started with.
    acceleration: String,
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
        .flat_map(|app| folders.iter().flatten().map(move |folder| Path::new(folder).join(app)))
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
        "on" => vec!["--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--enable-zero-copy"],
        _ => vec![],
    }
}

/// Starts it and waits for its socket. Nothing when it ends first, as it does when another one
/// already holds the profile.
fn launch(program: &Path, profile: &Path, acceleration: &str) -> Option<(Child, String)> {
    let port = TcpListener::bind("127.0.0.1:0").ok()?.local_addr().ok()?.port();
    let mut child = spawn::command(program)
        .args(["--headless=new", "--no-first-run", "--no-default-browser-check"])
        .args(gpu_flags(acceleration))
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
    line.trim().strip_prefix("DevTools listening on ").map(str::to_owned)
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
pub fn chrome_start(app: tauri::AppHandle, chrome: State<Chrome>, acceleration: String) -> Result<Option<String>, String> {
    let mut running = chrome.0.lock().map_err(|e| e.to_string())?;
    if let Some(it) = running.as_ref() {
        // A browser another Brisa started cannot be restarted, so it is used as it is.
        if listening(&it.socket) && (it.acceleration == acceleration || it.child.is_none()) {
            return Ok(Some(it.socket.clone()));
        }
    }
    if let Some(mut child) = running.take().and_then(|gone| gone.child) {
        quit(&mut child);
    }
    let Some(program) = find() else { return Ok(None) };
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    // One profile, so that cookies and storage are kept. Only one browser can hold it: a second
    // Brisa, or one started after a crash, uses the browser that already does.
    let profile = cache.join("chrome");
    let note = profile.join("brisa-socket");
    let (child, socket) = match launch(&program, &profile, &acceleration) {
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
    *running = Some(Running { child, program, socket: socket.clone(), cache, acceleration });
    Ok(Some(socket))
}

/// The address of Chrome's DevTools for one preview page, to show in a card.
#[tauri::command(async)]
pub fn chrome_devtools(chrome: State<Chrome>, page: String) -> Result<String, String> {
    let running = chrome.0.lock().map_err(|e| e.to_string())?;
    let it = running.as_ref().ok_or("Chrome is not running")?;
    let address = address_of(&it.socket).ok_or("Unknown socket")?;
    Ok(format!("http://{address}/devtools/devtools_app.html?ws={address}/devtools/page/{page}"))
}

/// Asks it to end, so that cookies and storage are written, and kills it if it takes too long.
fn quit(child: &mut Child) {
    #[cfg(unix)]
    {
        let _ = std::process::Command::new("kill").args(["-TERM", &child.id().to_string()]).status();
        for _ in 0..30 {
            if child.try_wait().ok().flatten().is_some() {
                return;
            }
            thread::sleep(Duration::from_millis(100));
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Called as Brisa quits.
pub fn stop(chrome: &Chrome) {
    let running = chrome.0.lock().ok().and_then(|mut running| running.take());
    if let Some(mut child) = running.and_then(|it| it.child) {
        quit(&mut child);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_acceleration_to_flags() {
        assert!(gpu_flags("auto").is_empty());
        assert_eq!(gpu_flags("off"), ["--disable-gpu"]);
        assert!(gpu_flags("on").contains(&"--ignore-gpu-blocklist"));
    }

    #[test]
    fn reads_the_socket_from_what_chrome_prints() {
        let line = "DevTools listening on ws://127.0.0.1:9222/devtools/browser/abc\r";
        assert_eq!(socket_in(line).as_deref(), Some("ws://127.0.0.1:9222/devtools/browser/abc"));
        assert_eq!(socket_in("[1:2:ERROR] something else"), None);
        assert_eq!(address_of("ws://127.0.0.1:9222/devtools/browser/abc"), Some("127.0.0.1:9222"));
    }
}
