//! The SQLite databases of a project (docs/database-sqlite.md). SQLite is part of Brisa, so all of it is here: nothing of
//! the project runs except its SQL, which cannot reach other files.

mod backups;
mod file;
pub(crate) mod project;
mod rows;
mod schema;
mod service;
#[cfg(test)]
mod tests;

use crate::db::{self, Result};
use serde_json::Value;
use service::{Ask, General, Service};
use sha2::{Digest, Sha256};
use std::path::PathBuf;

/// Where Brisa keeps what is about a project on this computer.
fn folder(root: &str) -> Result<PathBuf> {
    let name: String = Sha256::digest(root).iter().take(12).map(|b| format!("{b:02x}")).collect();
    Ok(crate::settings::folder()?.join("sqlite").join(name))
}

/// Everything that the card asks of a database, which is named by its project and its key there: a path, `c:1` for a
/// copy, or `none` before there is one.
#[tauri::command]
pub async fn sqlite(root: String, key: String, ask: Ask, general: General) -> Result<Value> {
    db::blocking(move || Service::new(&root, folder(&root)?, general).ask(&key, ask)).await
}
