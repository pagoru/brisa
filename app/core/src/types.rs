//! Runs one TypeScript service (app/core/types) per open project and passes JSON lines to the UI.

use crate::toolchain::{self, Tool};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, Stdio},
    sync::{Mutex, mpsc},
};
use tauri::{AppHandle, Manager, State, ipc::Channel, path::BaseDirectory};

/// A running service and the queue its writer thread drains into the service's standard input.
/// Writing happens on that thread, so a service that is busy (it reads one line at a time and a full
/// pipe blocks the writer) can never hold up the window, which sends from its main thread.
pub struct Running {
    child: Child,
    input: mpsc::Sender<String>,
}

#[derive(Default)]
pub struct Service(Mutex<HashMap<String, Running>>);

/// Each running service: its process and project.
pub fn processes(service: &Service) -> Vec<(u32, String)> {
    let service = service.0.lock().unwrap();
    let project = |key: &str| key.split('\0').next().unwrap_or_default().to_owned();
    service.iter().map(|(key, it)| (it.child.id(), project(key))).collect()
}

fn stop(running: Option<Running>) {
    if let Some(Running { mut child, input }) = running {
        // Ends the writer thread, which may be waiting on a full pipe.
        drop(input);
        let _ = child.kill();
        let _ = child.wait();
    }
}

type Result<T> = std::result::Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Each project has two services: one for the editor, one for the background scan.
fn key(root: &str, background: bool) -> String {
    if background {
        format!("{root}\0background")
    } else {
        root.to_owned()
    }
}

/// The TypeScript the service uses when the project pins none.
const TYPESCRIPT: &str = "5.9.3";

/// The version a project gets, and whether it pins it.
pub fn typescript_of(root: &Path) -> Result<(String, bool)> {
    let pinned = toolchain::installed(root, Tool::Typescript)?;
    let of = pinned.map_or_else(|| (TYPESCRIPT.to_owned(), false), |(version, _)| (version, true));
    let version = &of.0;
    if version.split('.').next().and_then(|n| n.parse().ok()) >= Some(7) {
        return Err(format!(
            "TypeScript {version} is not supported yet: pin 6 or older"
        ));
    }
    Ok(of)
}

/// Points the service's `typescript` import at the pinned version.
fn import_map(app: &AppHandle, root: &Path) -> Result<PathBuf> {
    let (version, _) = typescript_of(root)?;
    let folder = app.path().app_cache_dir().map_err(err)?;
    std::fs::create_dir_all(&folder).map_err(err)?;
    let file = folder.join(format!("typescript-{version}.json"));
    let map = format!(r#"{{"imports":{{"typescript":"npm:typescript@{version}"}}}}"#);
    std::fs::write(&file, map).map_err(err)?;
    Ok(file)
}

/// Apps started from Finder have a short PATH, so also look in the usual install folders.
fn deno() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    let path = crate::spawn::var("PATH").unwrap_or_default();
    std::env::split_paths(&path)
        .chain([
            PathBuf::from(home).join(".deno/bin"),
            "/opt/homebrew/bin".into(),
            "/usr/local/bin".into(),
        ])
        .map(|dir| dir.join("deno"))
        .find(|file| file.is_file())
        .unwrap_or_else(|| "deno".into())
}

/// The Deno a project's service runs in: the pinned one, or else the installed one.
pub fn deno_of(project: &Path) -> Result<PathBuf> {
    let pinned = toolchain::installed(project, Tool::Deno)?;
    Ok(pinned.map_or_else(deno, |(_, folder)| {
        folder
            .join("bin")
            .join(format!("deno{}", std::env::consts::EXE_SUFFIX))
    }))
}

/// Off the main thread: it starts a process.
#[tauri::command(async)]
pub fn types_start(
    root: String,
    background: bool,
    output: Channel<String>,
    app: AppHandle,
    state: State<Service>,
) -> Result<()> {
    let script = if cfg!(debug_assertions) {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("types/main.ts")
    } else {
        app.path()
            .resolve("types/main.ts", BaseDirectory::Resource)
            .map_err(err)?
    };
    let project = Path::new(&root);
    let mut command = crate::spawn::command(deno_of(project)?);
    toolchain::apply(&mut command, project);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // The background service (problems scan) takes what the machine has left over, in CPU and disk.
        // The one that answers the editor keeps normal priority.
        // SAFETY: only calls that are safe between fork and exec (no allocation, no locks).
        if background {
            unsafe {
                command.pre_exec(|| {
                    libc::nice(10);
                    #[cfg(target_os = "linux")]
                    libc::syscall(libc::SYS_ioprio_set, 1, 0, (3 << 13) as libc::c_long);
                    #[cfg(target_os = "macos")]
                    libc::setpriority(libc::PRIO_DARWIN_PROCESS, 0, libc::PRIO_DARWIN_BG);
                    Ok(())
                });
            }
        }
    }
    let mut child = command
        .args(["run", "-A", "--no-config", "--no-lock", "--import-map"])
        .arg(import_map(&app, project)?)
        .arg(script)
        .arg(&root)
        .current_dir(&root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not start Deno for TypeScript types: {e}"))?;
    let stdout = child.stdout.take().ok_or("No output from Deno")?;
    let mut stdin = child.stdin.take().ok_or("No input to Deno")?;
    let (input, queue) = mpsc::channel::<String>();
    std::thread::spawn(move || {
        // In order, one line each. A write error means the service is gone.
        for line in queue {
            if writeln!(stdin, "{line}").and_then(|_| stdin.flush()).is_err() {
                break;
            }
        }
    });
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(|l| l.ok()) {
            if output.send(line).is_err() {
                break;
            }
        }
    });
    // Stopped after the lock is let go: waiting for the old process must not hold up sends.
    let old = state
        .0
        .lock()
        .unwrap()
        .insert(key(&root, background), Running { child, input });
    stop(old);
    Ok(())
}

#[tauri::command]
pub fn types_send(
    root: String,
    background: bool,
    line: String,
    state: State<Service>,
) -> Result<()> {
    // Only queues the line: never waits for the service.
    let services = state.0.lock().unwrap();
    let running = services
        .get(&key(&root, background))
        .ok_or("The TypeScript service is not running")?;
    running
        .input
        .send(line)
        .map_err(|_| "The TypeScript service is not running".to_owned())
}

#[tauri::command(async)]
pub fn types_stop(root: String, state: State<Service>) {
    let (editor, background) = {
        let mut services = state.0.lock().unwrap();
        (
            services.remove(&key(&root, false)),
            services.remove(&key(&root, true)),
        )
    };
    stop(editor);
    stop(background);
}
