//! What the computer uses, and which part of it Brisa and its tasks do, for the header, the rail and the
//! System Usage card. Nothing is measured unless the window asks. See docs/system-usage.md.

mod details;
mod disk;
mod gpu;
mod measure;
mod programs;

use crate::{chrome, git::run::blocking, lsp, terminal, types};
use measure::{Machine, Meter, Sample};
use programs::{Kind, Label, Program};
use std::{
    collections::HashMap,
    path::Path,
    sync::{Arc, Mutex},
};
use tauri::{AppHandle, Manager, State};

/// One for all that shows usage in this window.
#[derive(Default)]
pub struct Usage(Arc<Mutex<Option<Meter>>>);

#[derive(serde::Serialize)]
pub struct Answer {
    machine: Machine,
    /// Those the window lacks, oldest first.
    samples: Vec<Sample>,
    /// As of the last sample.
    programs: Vec<Program>,
}

/// Measures now, unless that was just done. `since` is the time of the last sample the window has.
#[tauri::command]
pub async fn usage_read(root: String, since: u64, app: AppHandle, usage: State<'_, Usage>) -> Result<Answer, String> {
    let usage = usage.0.clone();
    blocking(move || {
        let labels = labels(&app);
        let mut meter = usage.lock().map_err(|e| e.to_string())?;
        let meter = match &mut *meter {
            Some(meter) => meter,
            empty => empty.insert(Meter::new()),
        };
        meter.measure(&labels);
        Ok(Answer {
            machine: meter.machine(Path::new(&root)),
            samples: meter.since(since),
            programs: meter.programs(),
        })
    })
    .await
}

/// More about the processes of a row that is open.
#[tauri::command]
pub async fn usage_details(pids: Vec<u32>) -> Result<details::Details, String> {
    blocking(move || Ok(details::of(&pids))).await
}

/// Forgets it all: the setting was turned off.
#[tauri::command]
pub async fn usage_stop(usage: State<'_, Usage>) -> Result<(), String> {
    let usage = usage.0.clone();
    blocking(move || {
        *usage.lock().map_err(|e| e.to_string())? = None;
        Ok(())
    })
    .await
}

/// What Brisa started, by process id.
fn labels(app: &AppHandle) -> HashMap<u32, Label> {
    let mut found = HashMap::from([(std::process::id(), Label::new(Kind::Window, "", ""))]);
    for (pid, id, task) in terminal::processes(&app.state::<terminal::Terminals>()) {
        found.insert(pid, Label::new(Kind::Terminal, &id, task.as_deref().unwrap_or_default()));
    }
    for (pid, root, server) in lsp::processes(&app.state::<lsp::Servers>()) {
        found.insert(pid, Label::new(Kind::Server, &server, &root));
    }
    for (pid, root) in types::processes(&app.state::<types::Service>()) {
        found.insert(pid, Label::new(Kind::Types, "", &root));
    }
    if let Some(pid) = chrome::process(&app.state::<chrome::Chrome>()) {
        found.insert(pid, Label::new(Kind::Preview, "", ""));
    }
    found
}
