//! Tells the UI when the app was reinstalled while running (see app/brisa.sh).

use std::{fs, time::SystemTime};
use tauri::State;

pub struct Started(Option<SystemTime>);

fn installed() -> Option<SystemTime> {
    fs::metadata(std::env::current_exe().ok()?)
        .ok()?
        .modified()
        .ok()
}

impl Started {
    pub fn now() -> Self {
        Started(installed())
    }
}

#[tauri::command]
pub fn update_ready(started: State<Started>) -> bool {
    installed().is_some_and(|current| Some(current) != started.0)
}
