//! The Web Preview in a window of its own: a process started with `--preview[=<url>]` after the
//! folder. Each project has at most one. The windows talk through small files in
//! `preview/<project>/` next to the settings:
//! - `window.lock` is locked while the preview window is open.
//! - `ask.json` is what another window last asked it: to come to the front, on an address if given.
//! - `servers-<pid>.json` has the servers that the terminals of one Brisa window run.
//!
//! See docs/preview-window.md.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpStream},
    path::{Path, PathBuf},
    sync::OnceLock,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};

/// Marks a process that shows only the Web Preview of its folder: `--preview` or `--preview=<url>`.
const FLAG: &str = "--preview";
/// Tells the page of the preview window to read its files again.
const CHANGED: &str = "preview-window-changed";
const EVERY: Duration = Duration::from_millis(300);
/// A server on this computer that takes longer to accept a connection counts as stopped.
const CONNECT: Duration = Duration::from_millis(300);

/// Kept open, and so locked, until this process ends.
static LOCK: OnceLock<File> = OnceLock::new();

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct Ask {
    url: Option<String>,
    /// Makes two equal asks differ.
    at: u128,
}

#[derive(Serialize)]
pub struct Shared {
    ask: Option<Ask>,
    servers: Vec<serde_json::Value>,
}

/// The address after `--preview=` (empty when none), or `None` when this is not a preview window.
pub fn arg() -> Option<String> {
    address_in(std::env::args())
}

fn address_in(args: impl IntoIterator<Item = String>) -> Option<String> {
    args.into_iter().find_map(|arg| match arg.strip_prefix(FLAG)? {
        "" => Some(String::new()),
        rest => rest.strip_prefix('=').map(str::to_string),
    })
}

fn web(url: Option<String>) -> Option<String> {
    url.filter(|url| url.starts_with("http://") || url.starts_with("https://"))
}

/// The files of one project, whichever way its path is written.
fn place(base: &Path, folder: &str) -> PathBuf {
    let real = fs::canonicalize(folder).unwrap_or_else(|_| folder.into());
    let hash = Sha256::digest(real.to_string_lossy().as_bytes());
    let name: String = hash.iter().take(8).map(|b| format!("{b:02x}")).collect();
    base.join(name)
}

fn dir(folder: &str) -> Result<PathBuf, String> {
    let dir = place(&crate::settings::folder()?.join("preview"), folder);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// The lock of the project's preview window, or `None` while a window has it.
fn lock(dir: &Path) -> Option<File> {
    let file = File::options().create(true).append(true).open(dir.join("window.lock")).ok()?;
    file.try_lock().ok()?;
    Some(file)
}

/// Written beside and moved into place, so that no one reads half a file.
fn write(path: &Path, text: &str) -> Result<(), String> {
    let part = path.with_extension(format!("{}.part", std::process::id()));
    fs::write(&part, text).and_then(|()| fs::rename(&part, path)).map_err(|e| e.to_string())
}

fn ask(dir: &Path, url: Option<String>) -> Result<(), String> {
    let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    let text = serde_json::to_string(&Ask { url, at }).map_err(|e| e.to_string())?;
    write(&dir.join("ask.json"), &text)
}

fn asked(dir: &Path) -> Option<Ask> {
    serde_json::from_str(&fs::read_to_string(dir.join("ask.json")).ok()?).ok()
}

/// The servers of every Brisa window on the project. The file of a window that is gone is deleted.
fn servers(dir: &Path) -> Vec<serde_json::Value> {
    let mut files: Vec<(PathBuf, u32)> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let pid = name.strip_prefix("servers-")?.strip_suffix(".json")?.parse().ok()?;
            Some((entry.path(), pid))
        })
        .collect();
    files.sort();
    files
        .into_iter()
        .filter(|(path, pid)| {
            // Windows cannot tell: there the file goes when its window quits.
            let there = !cfg!(unix) || crate::window_state::alive(*pid);
            if !there {
                let _ = fs::remove_file(path);
            }
            there
        })
        .filter_map(|(path, _)| serde_json::from_str::<Vec<_>>(&fs::read_to_string(path).ok()?).ok())
        .flatten()
        .collect()
}

/// Called first in `main`. A preview window whose project already has one hands its address over
/// and returns false: the process ends without a window.
pub fn claim() -> bool {
    let Some(url) = arg() else { return true };
    let Some(dir) = std::env::args().nth(1).and_then(|folder| dir(&folder).ok()) else {
        return true;
    };
    match lock(&dir) {
        Some(file) => {
            // What was asked of an earlier window.
            let _ = fs::remove_file(dir.join("ask.json"));
            let _ = LOCK.set(file);
            true
        }
        None => ask(&dir, web(Some(url))).is_err(),
    }
}

/// In a preview window, watches for what other windows ask and share.
pub fn watch(app: &AppHandle) {
    if arg().is_none() {
        return;
    }
    let Some(dir) = std::env::args().nth(1).and_then(|folder| dir(&folder).ok()) else {
        return;
    };
    let app = app.clone();
    std::thread::spawn(move || {
        let mut last = (None, Vec::new());
        loop {
            let now = (asked(&dir), servers(&dir));
            if now != last {
                if now.0.is_some() && now.0 != last.0 {
                    raise(&app);
                }
                last = now;
                let _ = app.emit(CHANGED, ());
            }
            std::thread::sleep(EVERY);
        }
    });
}

fn raise(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Called on exit: the servers of this window stop with it.
pub fn forget() {
    let Ok(base) = crate::settings::folder().map(|f| f.join("preview")) else {
        return;
    };
    let name = format!("servers-{}.json", std::process::id());
    for project in fs::read_dir(base).into_iter().flatten().flatten() {
        let _ = fs::remove_file(project.path().join(&name));
    }
}

/// Shows the Web Preview of `folder` in its own window, on `url` if given. Starts the window
/// (a new process) or brings the open one to the front.
#[tauri::command(async)]
pub fn preview_window_open(app: AppHandle, folder: String, url: Option<String>) -> Result<(), String> {
    if !Path::new(&folder).is_dir() {
        return Err("That folder does not exist".into());
    }
    let url = web(url);
    let dir = dir(&folder)?;
    // The lock is let go at once: the new process takes it.
    if lock(&dir).is_none() {
        return ask(&dir, url);
    }
    let flag = url.map_or_else(|| FLAG.to_string(), |url| format!("{FLAG}={url}"));
    crate::update::open_with(&app, Some(&folder), true, &[&flag]);
    Ok(())
}

/// Set when this process is a preview window: its address, empty when none was given.
#[tauri::command]
pub fn preview_window_mode() -> Option<String> {
    arg()
}

/// Tells the project's preview window which servers the terminals of this window run.
#[tauri::command(async)]
pub fn preview_window_share(folder: String, servers: Vec<serde_json::Value>) -> Result<(), String> {
    let path = dir(&folder)?.join(format!("servers-{}.json", std::process::id()));
    write(&path, &serde_json::to_string(&servers).map_err(|e| e.to_string())?)
}

/// What the other windows asked this preview window and shared with it.
#[tauri::command(async)]
pub fn preview_window_read(folder: String) -> Result<Shared, String> {
    let dir = dir(&folder)?;
    Ok(Shared { ask: asked(&dir), servers: servers(&dir) })
}

/// Which of these ports of this computer accept connections.
#[tauri::command(async)]
pub fn preview_ports_open(ports: Vec<u16>) -> Vec<u16> {
    let local = [IpAddr::V4(Ipv4Addr::LOCALHOST), IpAddr::V6(Ipv6Addr::LOCALHOST)];
    ports
        .into_iter()
        .filter(|port| local.iter().any(|ip| TcpStream::connect_timeout(&SocketAddr::new(*ip, *port), CONNECT).is_ok()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("brisa-preview-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn reads_the_flag() {
        let of = |args: &[&str]| address_in(args.iter().map(|a| a.to_string()));
        assert_eq!(of(&["brisa", "/code", "--new-window"]), None);
        assert_eq!(of(&["brisa", "/code", "--preview"]), Some(String::new()));
        assert_eq!(of(&["brisa", "/code", "--preview=http://localhost:1/"]), Some("http://localhost:1/".into()));
        assert_eq!(of(&["brisa", "/code", "--previews"]), None);
    }

    #[test]
    fn only_one_window_has_the_lock() {
        let dir = temp("lock");
        let first = lock(&dir);
        assert!(first.is_some());
        assert!(lock(&dir).is_none());
        drop(first);
        assert!(lock(&dir).is_some());
    }

    #[test]
    fn hands_over_an_address() {
        let dir = temp("ask");
        assert_eq!(asked(&dir), None);
        ask(&dir, web(Some("http://localhost:3000".into()))).unwrap();
        let first = asked(&dir).unwrap();
        assert_eq!(first.url.as_deref(), Some("http://localhost:3000"));
        ask(&dir, web(Some("file:///etc/passwd".into()))).unwrap();
        assert_eq!(asked(&dir).unwrap().url, None);
        assert_ne!(asked(&dir).unwrap(), first);
    }

    #[cfg(unix)]
    #[test]
    fn drops_the_servers_of_a_window_that_is_gone() {
        let dir = temp("servers");
        let own = dir.join(format!("servers-{}.json", std::process::id()));
        // Above any process id the systems give out.
        let gone = dir.join("servers-2000000000.json");
        fs::write(&own, r#"[{"url":"http://localhost:1"}]"#).unwrap();
        fs::write(&gone, r#"[{"url":"http://localhost:2"}]"#).unwrap();
        assert_eq!(servers(&dir), [serde_json::json!({ "url": "http://localhost:1" })]);
        assert!(!gone.exists());
    }

    #[test]
    fn tells_open_ports_from_closed_ones() {
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let open = listener.local_addr().unwrap().port();
        let other = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let closed = other.local_addr().unwrap().port();
        drop(other);
        assert_eq!(preview_ports_open(vec![open, closed]), [open]);
    }
}
