//! Runs one TypeScript service (app/core/types) per open project and passes JSON lines to the UI.

use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Mutex,
};
use tauri::{AppHandle, Manager, State, ipc::Channel, path::BaseDirectory};

#[derive(Default)]
pub struct Service(Mutex<HashMap<String, Child>>);

fn stop(child: Option<Child>) {
    if let Some(mut child) = child {
        let _ = child.kill();
        let _ = child.wait();
    }
}

type Result<T> = std::result::Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Apps started from Finder have a short PATH, so also look in the usual install folders.
fn deno() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    let path = std::env::var("PATH").unwrap_or_default();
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

#[tauri::command]
pub fn types_start(
    root: String,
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
    let mut child = Command::new(deno())
        .args(["run", "-A", "--no-config", "--no-lock"])
        .arg(script)
        .arg(&root)
        .current_dir(&root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not start Deno for TypeScript types: {e}"))?;
    let stdout = child.stdout.take().ok_or("No output from Deno")?;
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(|l| l.ok()) {
            if output.send(line).is_err() {
                break;
            }
        }
    });
    stop(state.0.lock().unwrap().insert(root, child));
    Ok(())
}

#[tauri::command]
pub fn types_send(root: String, line: String, state: State<Service>) -> Result<()> {
    let mut services = state.0.lock().unwrap();
    let stdin = services.get_mut(&root).and_then(|c| c.stdin.as_mut());
    let stdin = stdin.ok_or("The TypeScript service is not running")?;
    writeln!(stdin, "{line}").map_err(err)
}

#[tauri::command]
pub fn types_stop(root: String, state: State<Service>) {
    stop(state.0.lock().unwrap().remove(&root));
}
