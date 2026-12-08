//! The installed Chrome that draws the Web Preview, headless. Brisa only starts and stops it: the
//! card talks to it over the DevTools protocol. See docs/preview.md.

use crate::spawn;
use std::{
    io::{BufRead, BufReader},
    net::TcpListener,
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
    child: Child,
    program: PathBuf,
    /// The browser's own DevTools socket.
    socket: String,
    /// Where profiles are kept.
    cache: PathBuf,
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

/// Starts it and waits for its socket. Nothing when it ends first, as it does when another one
/// already holds the profile.
fn launch(program: &Path, profile: &Path) -> Option<(Child, String)> {
    let port = TcpListener::bind("127.0.0.1:0").ok()?.local_addr().ok()?.port();
    let mut child = spawn::command(program)
        .args(["--headless=new", "--no-first-run", "--no-default-browser-check"])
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

/// The socket of the preview browser, started if it is not running. Nothing when none is installed.
#[tauri::command(async)]
pub fn chrome_start(app: tauri::AppHandle, chrome: State<Chrome>) -> Result<Option<String>, String> {
    let mut running = chrome.0.lock().map_err(|e| e.to_string())?;
    if let Some(it) = running.as_mut() {
        if matches!(it.child.try_wait(), Ok(None)) {
            return Ok(Some(it.socket.clone()));
        }
    }
    let Some(program) = find() else { return Ok(None) };
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    // The kept profile has cookies and storage. A second Brisa gets one of its own.
    let (child, socket) = launch(&program, &cache.join("chrome"))
        .or_else(|| launch(&program, &spare(&cache)))
        .ok_or_else(|| format!("{} did not start", program.display()))?;
    *running = Some(Running { child, program, socket: socket.clone(), cache });
    Ok(Some(socket))
}

fn spare(cache: &Path) -> PathBuf {
    cache.join(format!("chrome-{}", std::process::id()))
}

/// Chrome's DevTools for one preview page, in a window of its own.
#[tauri::command(async)]
pub fn chrome_devtools(chrome: State<Chrome>, page: String) -> Result<(), String> {
    let running = chrome.0.lock().map_err(|e| e.to_string())?;
    let it = running.as_ref().ok_or("Chrome is not running")?;
    let address = it
        .socket
        .strip_prefix("ws://")
        .and_then(|rest| rest.split('/').next())
        .ok_or("Unknown socket")?;
    let url = format!("http://{address}/devtools/inspector.html?ws={address}/devtools/page/{page}");
    let mut child = spawn::command(&it.program)
        .args(["--no-first-run", "--no-default-browser-check"])
        .arg(format!("--user-data-dir={}", it.cache.join("chrome-devtools").display()))
        .arg(format!("--app={url}"))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    thread::spawn(move || child.wait());
    Ok(())
}

/// Called as Brisa quits.
pub fn stop(chrome: &Chrome) {
    let Some(mut it) = chrome.0.lock().ok().and_then(|mut running| running.take()) else { return };
    let _ = it.child.kill();
    let _ = it.child.wait();
    let _ = std::fs::remove_dir_all(spare(&it.cache));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_socket_from_what_chrome_prints() {
        let line = "DevTools listening on ws://127.0.0.1:9222/devtools/browser/abc\r";
        assert_eq!(socket_in(line).as_deref(), Some("ws://127.0.0.1:9222/devtools/browser/abc"));
        assert_eq!(socket_in("[1:2:ERROR] something else"), None);
    }
}
