//! Remembers where the window was (monitor, size, position, maximized, full screen) in
//! `window.json` next to the settings, and puts a new window back there.
//! Open windows (one per process) list their spot in `windows/<pid>.json`, so a new one cascades.
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Window, WindowEvent};

const FILE: &str = "window.json";
/// Where another open window starts: a window at the same spot moves down and right by this much.
const CASCADE: i32 = 32;
/// After the last move, resize, maximize or full screen change, the spot is saved this much later.
const SETTLE: Duration = Duration::from_millis(300);

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
struct Rect {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
struct Saved {
    /// The normal rectangle, kept while the window is maximized or full screen.
    rect: Rect,
    /// The window as it was while maximized. Put back as it is when the system ignores maximize.
    #[serde(default)]
    full: Option<Rect>,
    #[serde(default)]
    maximized: bool,
    #[serde(default)]
    fullscreen: bool,
}

#[derive(Default)]
pub struct State {
    pending: AtomicBool,
    /// Set while the window was put back maximized by size alone, to keep the flag.
    stand_in: Mutex<Option<Saved>>,
    /// Until then, the window is still being put back and its events are not the user's.
    settling: Mutex<Option<std::time::Instant>>,
    rect: Mutex<Option<Rect>>,
}

fn read(path: &Path) -> Option<Saved> {
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

fn write(path: &Path, saved: &Saved) {
    let Ok(text) = serde_json::to_string(saved) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let temp = path.with_extension("tmp");
    if fs::write(&temp, text).is_ok() {
        let _ = fs::rename(&temp, path);
    }
}

fn folder() -> Option<PathBuf> {
    crate::settings::folder().ok()
}

fn mine() -> Option<PathBuf> {
    Some(
        folder()?
            .join("windows")
            .join(format!("{}.json", std::process::id())),
    )
}

#[cfg(unix)]
pub fn alive(pid: u32) -> bool {
    // SAFETY: signal 0 only checks that the process exists.
    unsafe {
        libc::kill(pid as i32, 0) == 0
            || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
    }
}

/// Without a way to tell, leftovers of a crash would push new windows around, so none count.
#[cfg(not(unix))]
pub fn alive(_pid: u32) -> bool {
    false
}

/// Where the other open windows are.
fn others() -> Vec<Rect> {
    let Some(dir) = folder().map(|f| f.join("windows")) else {
        return Vec::new();
    };
    let own = std::process::id();
    let mut found = Vec::new();
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        let pid = path
            .file_stem()
            .and_then(|s| s.to_str())
            .and_then(|s| s.parse::<u32>().ok());
        let Some(pid) = pid.filter(|pid| *pid != own) else {
            continue;
        };
        if !alive(pid) {
            let _ = fs::remove_file(&path);
        } else if let Some(saved) = read(&path) {
            found.push(saved.rect);
        }
    }
    found
}

fn overlap(a: &Rect, b: (i32, i32, i32, i32)) -> i64 {
    let w = (a.x + a.width as i32).min(b.2) - a.x.max(b.0);
    let h = (a.y + a.height as i32).min(b.3) - a.y.max(b.1);
    if w > 0 && h > 0 {
        w as i64 * h as i64
    } else {
        0
    }
}

/// Keeps the rectangle on a connected screen: on the one it overlaps most, or else the primary one.
fn fit(rect: Rect, areas: &[(i32, i32, i32, i32)], primary: Option<(i32, i32, i32, i32)>) -> Rect {
    let Some(area) = areas
        .iter()
        .copied()
        .max_by_key(|area| overlap(&rect, *area))
        .filter(|area| overlap(&rect, *area) > 0)
        .or(primary)
        .or(areas.first().copied())
    else {
        return rect;
    };
    let width = rect.width.min((area.2 - area.0).max(1) as u32);
    let height = rect.height.min((area.3 - area.1).max(1) as u32);
    let moved = overlap(&rect, area) == 0;
    let (x, y) = if moved {
        (
            area.0 + ((area.2 - area.0) - width as i32) / 2,
            area.1 + ((area.3 - area.1) - height as i32) / 2,
        )
    } else {
        (
            rect.x.clamp(area.0, (area.2 - width as i32).max(area.0)),
            rect.y.clamp(area.1, (area.3 - height as i32).max(area.1)),
        )
    };
    Rect {
        x,
        y,
        width,
        height,
    }
}

/// Moves and sizes the window like the last one, then shows it. Always shows it.
pub fn restore(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let saved = folder().and_then(|f| read(&f.join(FILE)));
    if let Some(saved) = saved {
        let areas: Vec<_> = window
            .available_monitors()
            .unwrap_or_default()
            .iter()
            .map(|m| {
                let area = m.work_area();
                let (p, s) = (area.position, area.size);
                (p.x, p.y, p.x + s.width as i32, p.y + s.height as i32)
            })
            .collect();
        let primary = window.primary_monitor().ok().flatten().map(|m| {
            let area = m.work_area();
            let (p, s) = (area.position, area.size);
            (p.x, p.y, p.x + s.width as i32, p.y + s.height as i32)
        });
        let mut rect = saved.rect;
        let taken = others();
        for _ in 0..10 {
            if taken
                .iter()
                .any(|o| (o.x - rect.x).abs() < CASCADE && (o.y - rect.y).abs() < CASCADE)
            {
                rect.x += CASCADE;
                rect.y += CASCADE;
            } else {
                break;
            }
        }
        let rect = fit(rect, &areas, primary);
        // Position first: the window starts on the screen under the cursor, and moving it to the
        // saved screen may change the scale before the size is set.
        let _ = window.set_position(PhysicalPosition::new(rect.x, rect.y));
        let _ = window.set_size(PhysicalSize::new(rect.width, rect.height));
        let _ = window.set_position(PhysicalPosition::new(rect.x, rect.y));
        *app.state::<State>().rect.lock().unwrap() = Some(rect);
        *app.state::<State>().settling.lock().unwrap() =
            Some(std::time::Instant::now() + Duration::from_millis(1500));
        // Maximizing (zooming on macOS) and full screen only work on a visible window.
        let _ = window.show();
        if saved.fullscreen {
            let _ = window.set_fullscreen(true);
        } else if saved.maximized {
            let _ = window.maximize();
            // Maximizing right after the first show can be dropped (seen on Wayland): ask again
            // until the window reports it, for under half a second.
            // If it never does (Wayland), the maximized size and place stand in for it.
            let window = window.clone();
            let app = app.clone();
            std::thread::spawn(move || {
                for attempt in 1..=3 {
                    std::thread::sleep(Duration::from_millis(150));
                    let now = window.is_maximized();
                    eprintln!("window_state: maximized after {attempt} tries: {now:?}");
                    if now.unwrap_or(false) {
                        return;
                    }
                    let _ = window.unmaximize();
                    let _ = window.maximize();
                }
                let Some(full) = saved.full else { return };
                let full = fit(full, &areas, primary);
                eprintln!("window_state: using the maximized size");
                *app.state::<State>().stand_in.lock().unwrap() = Some(Saved {
                    full: Some(full),
                    ..saved
                });
                let _ = window.set_position(PhysicalPosition::new(full.x, full.y));
                let _ = window.set_size(PhysicalSize::new(full.width, full.height));
                let _ = window.set_position(PhysicalPosition::new(full.x, full.y));
            });
        }
        return;
    }
    let _ = window.show();
}

/// Window events: remember the new spot.
pub fn track(window: &Window, event: &WindowEvent) {
    // A preview window must not overwrite where the main window was.
    if window.label() != "main" || crate::preview_window::arg().is_some() {
        return;
    }
    let closing = matches!(
        event,
        WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed
    );
    if !closing && !matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
        return;
    }
    let settling = window
        .state::<State>()
        .settling
        .lock()
        .unwrap()
        .is_some_and(|until| std::time::Instant::now() < until);
    if closing {
        save(window);
    } else if settling {
        return;
    } else if !window.state::<State>().pending.swap(true, Ordering::SeqCst) {
        let window = window.clone();
        std::thread::spawn(move || {
            // Maximizing and full screen change the size and the flag at different moments, so
            // save only once two looks in a row agree.
            let look = |w: &Window| {
                (
                    w.outer_position().ok(),
                    w.inner_size().ok(),
                    w.is_maximized().ok(),
                    w.is_fullscreen().ok(),
                )
            };
            let mut before = look(&window);
            for _ in 0..10 {
                std::thread::sleep(SETTLE);
                let now = look(&window);
                let same = now == before;
                before = now;
                if same {
                    break;
                }
            }
            window
                .state::<State>()
                .pending
                .store(false, Ordering::SeqCst);
            save(&window);
        });
    }
}

fn save(window: &Window) {
    let state = window.state::<State>();
    if window.is_minimized().unwrap_or(false) {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    let fullscreen = window.is_fullscreen().unwrap_or(false);
    let current = match (window.outer_position(), window.inner_size()) {
        (Ok(p), Ok(s)) if s.width > 0 && s.height > 0 => Some(Rect {
            x: p.x,
            y: p.y,
            width: s.width,
            height: s.height,
        }),
        _ => None,
    };
    // Put back by size alone: while it keeps that size, it is still the maximized window.
    let mut stand_in = state.stand_in.lock().unwrap();
    if let Some(kept) = *stand_in {
        let same = current.is_some_and(|c| {
            kept.full
                .is_some_and(|f| c.width == f.width && c.height == f.height)
        });
        if !maximized && !fullscreen && same {
            return;
        }
        *stand_in = None;
    }
    let mut rect = state.rect.lock().unwrap();
    let mut full = None;
    if maximized {
        full = current;
    } else if !fullscreen {
        // The size of a maximized or full screen window is not the one to come back to.
        if current.is_some() {
            *rect = current;
        }
    }
    let Some(rect) = *rect else { return };
    let saved = Saved {
        rect,
        full,
        maximized,
        fullscreen,
    };
    if let Some(dir) = folder() {
        write(&dir.join(FILE), &saved);
    }
    if let Some(path) = mine() {
        write(&path, &saved);
    }
}

/// This window is gone: it no longer takes a spot.
pub fn forget() {
    if let Some(path) = mine() {
        let _ = fs::remove_file(path);
    }
}
