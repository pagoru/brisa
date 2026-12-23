//! The Database cards: connections, their tables and rows, and queries. See docs/database.md. What differs between
//! databases is behind `Driver`; nothing else here knows MySQL.

pub(crate) mod export;
pub mod mysql;
mod queries;
mod sql;
pub(crate) mod store;
#[cfg(test)]
mod tests;
pub mod tunnel;

use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    pin::Pin,
    sync::{Arc, Mutex},
};
use export::Format;
use queries::Queries;
use store::{Connection, Keep, Kind, Secret};
use tauri::State;

/// What went wrong, so that the card can offer what to do about it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Failure {
    Message { message: String },
    /// The connection is gone. Opening it again may help.
    Lost { message: String },
    Password { secret: Secret, message: String },
    /// The encrypted file with the passwords is closed, or does not exist yet.
    Vault { exists: bool },
    /// `ssh` does not know the host.
    HostKey { host: String, fingerprint: String },
    /// The statement may change something: run it again with `write`.
    Writes,
    Cancelled,
}

impl From<String> for Failure {
    fn from(message: String) -> Self {
        Self::Message { message }
    }
}

impl From<&str> for Failure {
    fn from(message: &str) -> Self {
        message.to_owned().into()
    }
}

pub type Result<T> = std::result::Result<T, Failure>;
pub type Boxed<'a, T> = Pin<Box<dyn Future<Output = Result<T>> + Send + 'a>>;

#[derive(Debug, PartialEq, Serialize)]
pub struct Schema {
    name: String,
    /// The server's own, hidden unless asked for.
    system: bool,
}

#[derive(Debug, Serialize)]
pub struct Object {
    name: String,
    view: bool,
    /// An estimate.
    rows: Option<u64>,
    comment: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct Column {
    name: String,
    #[serde(rename = "type")]
    kind: String,
    nullable: bool,
    default: Option<String>,
    /// In the primary key.
    key: bool,
    extra: String,
    comment: String,
}

#[derive(Debug, Serialize)]
pub struct Index {
    name: String,
    unique: bool,
    kind: String,
    columns: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct ForeignKey {
    name: String,
    columns: Vec<String>,
    schema: String,
    table: String,
    references: Vec<String>,
    on_update: String,
    on_delete: String,
}

#[derive(Debug, Serialize)]
pub struct Table {
    columns: Vec<Column>,
    indexes: Vec<Index>,
    foreign_keys: Vec<ForeignKey>,
    create: String,
}

/// A value as the grid shows it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Cell {
    Null,
    Text(String),
    /// The start of a long value, or bytes in hexadecimal. `size` is in bytes.
    Part { text: String, size: u64, binary: bool },
}

#[derive(Debug, Serialize)]
pub struct Head {
    name: String,
    number: bool,
    /// Its values can be changed, in rows that can.
    editable: bool,
}

#[derive(Debug, Default, Serialize)]
pub struct Rows {
    columns: Vec<Head>,
    rows: Vec<Vec<Cell>>,
    /// There are more after these.
    more: bool,
    /// For a statement that gives no rows.
    affected: Option<u64>,
    /// Milliseconds.
    took: u64,
    /// For a table whose rows can be changed: what tells each one apart, whatever is read later.
    keys: Vec<String>,
    /// Why the rows of a table cannot be changed.
    fixed: Option<String>,
}

/// A value on its own.
#[derive(Debug, Serialize)]
pub struct Whole {
    text: String,
    size: u64,
    binary: bool,
    /// Even here it is not all there.
    cut: bool,
}

/// New values for a row that was held.
#[derive(Debug, Deserialize)]
pub struct Change {
    key: String,
    cells: Vec<NewCell>,
}

#[derive(Debug, Deserialize)]
pub struct NewCell {
    column: String,
    /// `None` is `NULL`.
    value: Option<String>,
    /// The whole old value, when the grid only had its start.
    before: Option<String>,
}

/// Which rows of a table to read.
#[derive(Clone, Debug, Deserialize)]
pub struct Page {
    schema: String,
    table: String,
    /// A condition in SQL, as after `WHERE`.
    filter: String,
    /// What to sort by in SQL, as after `ORDER BY`.
    order: String,
    offset: u64,
}

/// Looking around and running queries do not wait for each other.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Lane {
    Browse,
    Query,
}

/// One open connection to a database. Everything is read only, except `query` with `write`, and `apply`.
pub trait Driver: Send + Sync {
    fn schemas(&self) -> Boxed<'_, Vec<Schema>>;
    /// Tables and views with their columns, for completion.
    fn names<'a>(&'a self, schema: &'a str) -> Boxed<'a, Vec<(String, Vec<String>)>>;
    fn objects<'a>(&'a self, schema: &'a str) -> Boxed<'a, Vec<Object>>;
    fn table<'a>(&'a self, schema: &'a str, table: &'a str) -> Boxed<'a, Table>;
    /// `key` names the result for `cell`, until it is replaced or forgotten.
    fn page<'a>(&'a self, key: &'a str, page: &'a Page) -> Boxed<'a, Rows>;
    fn query<'a>(&'a self, key: &'a str, schema: &'a str, text: &'a str, cursor: Option<usize>, write: bool) -> Boxed<'a, Rows>;
    fn cell<'a>(&'a self, key: &'a str, row: usize, column: usize) -> Boxed<'a, Whole>;
    /// Remembers a row of a page as it is now, for `apply` to tell whether someone else changed it.
    /// Again for a row that was held, it takes the place of what was remembered.
    fn hold(&self, key: &str, row: &str) -> Result<()>;
    /// Forgets all rows that `hold` remembers for a page.
    fn release(&self, key: &str);
    /// Changes held rows, all or none. Answers how many.
    fn apply<'a>(&'a self, key: &'a str, changes: &'a [Change]) -> Boxed<'a, usize>;
    /// The query of a page as a person would write it.
    fn text(&self, page: &Page) -> String;
    /// Rows as text, with their long values whole. `keys` finds them where `Rows` has some, else `rows` by place.
    /// `columns` are the chosen ones of each row, or nothing for all.
    fn export<'a>(&'a self, key: &'a str, rows: &'a [usize], keys: &'a [String], columns: &'a [Vec<usize>], format: Format) -> Boxed<'a, String>;
    fn forget(&self, key: &str);
    fn cancel(&self, lane: Lane) -> Boxed<'_, ()>;
    /// For what only MySQL has.
    fn mysql(&self) -> Option<&mysql::MySql> {
        None
    }
}

struct Open {
    driver: Box<dyn Driver>,
    /// Closes after the driver: fields are dropped in order.
    _tunnel: Option<tunnel::Tunnel>,
}

#[derive(Default)]
pub struct Databases(Mutex<HashMap<String, Arc<Open>>>);

impl Databases {
    fn get(&self, id: &str) -> Result<Arc<Open>> {
        let open = self.0.lock().unwrap().get(id).cloned();
        open.ok_or_else(|| Failure::Lost { message: "Not connected.".into() })
    }

    /// The tunnels are processes of their own, which would stay behind.
    pub fn close_all(&self) {
        self.0.lock().unwrap().clear();
    }
}

/// What the user typed. What is missing comes from where the connection keeps it.
#[derive(Clone, Default, Deserialize)]
pub struct Secrets {
    password: Option<String>,
    ssh: Option<String>,
}

impl Secrets {
    fn each(self) -> [(Secret, Option<String>); 2] {
        [(Secret::Database, self.password), (Secret::Ssh, self.ssh)]
    }
}

/// The keychain may wait for the user to unlock it.
pub async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    let done = tauri::async_runtime::spawn_blocking(work).await;
    done.map_err(|e| Failure::from(e.to_string()))?
}

/// `from` is where the secrets are, which a connection that is being edited may not say.
async fn connect(connection: Connection, typed: Secrets, trusted: Vec<String>, from: Keep) -> Result<Open> {
    let id = connection.id.clone();
    let has_ssh = connection.ssh.is_some();
    let secrets = blocking(move || {
        let saved = |which| match store::secret(&id, which, from) {
            Err(e @ Failure::Vault { .. }) => Err(e),
            // A keychain that stays locked is like one without the password: it is asked for.
            found => Ok(found.ok().flatten()),
        };
        Ok(Secrets {
            password: if typed.password.is_some() { typed.password } else { saved(Secret::Database)? },
            ssh: if typed.ssh.is_some() || !has_ssh { typed.ssh } else { saved(Secret::Ssh)? },
        })
    })
    .await?;
    let tunnel = match &connection.ssh {
        Some(ssh) => Some(tunnel::open(ssh, &connection.host, connection.port, secrets.ssh.as_deref(), &trusted).await?),
        None => None,
    };
    let port = tunnel.as_ref().map(|t| t.port);
    let driver = match connection.kind {
        Kind::MySql => Box::new(mysql::MySql::open(&connection, secrets.password, port).await?),
    };
    Ok(Open { driver, _tunnel: tunnel })
}

#[tauri::command]
pub async fn db_connections(root: String) -> Result<Vec<Connection>> {
    blocking(move || store::list(&root)).await
}

fn trash(path: &std::path::Path) -> Result<()> {
    Ok(crate::files::to_trash(path)?)
}

/// Why the system's keychain cannot be used, if so.
#[tauri::command]
pub async fn db_keychain() -> Result<Option<Failure>> {
    blocking(|| Ok(store::no_keychain())).await
}

/// See `store::put`.
#[tauri::command]
pub async fn db_save(root: String, connection: Connection, secrets: Secrets, state: State<'_, Databases>) -> Result<Option<Failure>> {
    let id = connection.id.clone();
    let unsaved = blocking(move || store::put(&root, connection, secrets.each())).await?;
    // It was opened with the old values.
    state.0.lock().unwrap().remove(&id);
    Ok(unsaved)
}

#[tauri::command]
pub async fn db_remove(root: String, id: String, state: State<'_, Databases>) -> Result<()> {
    state.0.lock().unwrap().remove(&id);
    blocking(move || {
        let keep = store::find(&root, &id)?.keep;
        store::remove(&root, &id)?;
        store::forget(&id, Secret::Database, keep)?;
        store::forget(&id, Secret::Ssh, keep)?;
        // To the Trash, not gone: they are the user's work.
        Queries::of(&id)?.folder().map_or(Ok(()), |folder| trash(&folder))
    })
    .await
}

/// Connects with what is in the form, and closes again.
#[tauri::command]
pub async fn db_test(root: String, connection: Connection, secrets: Secrets, trusted: Vec<String>) -> Result<()> {
    let id = connection.id.clone();
    let from = blocking(move || Ok(store::find(&root, &id).map_or(Keep::None, |c| c.keep))).await?;
    connect(connection, secrets, trusted, from).await.map(drop)
}

/// `keep` saves the typed secrets there once they worked. Answers why that failed: the connection is open all the same.
#[tauri::command]
pub async fn db_open(root: String, id: String, secrets: Secrets, trusted: Vec<String>, keep: Option<Keep>, state: State<'_, Databases>) -> Result<Option<Failure>> {
    let (folder, name) = (root.clone(), id.clone());
    let connection = blocking(move || {
        if keep == Some(Keep::File) {
            crate::vault::VAULT.ready()?;
        }
        store::find(&folder, &name)
    })
    .await?;
    let kept = Secrets { password: secrets.password.clone(), ssh: secrets.ssh.clone() };
    let from = connection.keep;
    let open = connect(connection.clone(), secrets, trusted, from).await?;
    state.0.lock().unwrap().insert(id, Arc::new(open));
    let Some(keep) = keep else { return Ok(None) };
    Ok(blocking(move || store::put(&root, Connection { keep, ..connection }, kept.each())).await.unwrap_or_else(Some))
}

#[tauri::command]
pub async fn db_close(id: String, state: State<'_, Databases>) -> Result<()> {
    state.0.lock().unwrap().remove(&id);
    Ok(())
}

/// Which of the connections are open, as after the window was reloaded.
#[tauri::command]
pub async fn db_opened(state: State<'_, Databases>) -> Result<Vec<String>> {
    Ok(state.0.lock().unwrap().keys().cloned().collect())
}

#[tauri::command]
pub async fn db_schemas(id: String, state: State<'_, Databases>) -> Result<Vec<Schema>> {
    state.get(&id)?.driver.schemas().await
}

#[tauri::command]
pub async fn db_show_schema(root: String, id: String, schema: String, visible: bool) -> Result<()> {
    blocking(move || store::show(&root, &id, &schema, visible)).await
}

#[tauri::command]
pub async fn db_names(id: String, schema: String, state: State<'_, Databases>) -> Result<Vec<(String, Vec<String>)>> {
    state.get(&id)?.driver.names(&schema).await
}

/// Which part of a text a run would take, in UTF-16 units: with `cursor` the statement there, else the only one.
#[tauri::command]
pub async fn db_outline(text: String, cursor: Option<usize>) -> Option<(usize, usize)> {
    sql::outline(&text, cursor)
}

#[tauri::command]
pub async fn db_hold(id: String, key: String, row: String, state: State<'_, Databases>) -> Result<()> {
    state.get(&id)?.driver.hold(&key, &row)
}

#[tauri::command]
pub async fn db_release(id: String, key: String, state: State<'_, Databases>) -> Result<()> {
    if let Ok(open) = state.get(&id) {
        open.driver.release(&key);
    }
    Ok(())
}

#[tauri::command]
pub async fn db_apply(id: String, key: String, changes: Vec<Change>, state: State<'_, Databases>) -> Result<usize> {
    state.get(&id)?.driver.apply(&key, &changes).await
}

#[tauri::command]
pub async fn db_page_text(id: String, page: Page, state: State<'_, Databases>) -> Result<String> {
    Ok(state.get(&id)?.driver.text(&page))
}

#[tauri::command]
pub async fn db_export(id: String, key: String, rows: Vec<usize>, keys: Vec<String>, columns: Vec<Vec<usize>>, format: Format, state: State<'_, Databases>) -> Result<String> {
    state.get(&id)?.driver.export(&key, &rows, &keys, &columns, format).await
}

#[tauri::command]
pub async fn db_query_join(text: String, more: String) -> sql::Joined {
    sql::join(&text, &more)
}

/// The query of a database that was written last.
#[tauri::command]
pub async fn db_query_latest(id: String, schema: String) -> Result<Option<String>> {
    blocking(move || Queries::of(&id)?.latest(&schema)).await
}

#[tauri::command]
pub async fn db_queries(id: String) -> Result<Vec<queries::Query>> {
    blocking(move || Queries::of(&id)?.list()).await
}

/// Answers its name.
#[tauri::command]
pub async fn db_query_create(id: String, schema: String, name: String, text: String) -> Result<String> {
    blocking(move || Queries::of(&id)?.create(&schema, &name, &text)).await
}

#[tauri::command]
pub async fn db_query_read(id: String, schema: String, name: String) -> Result<String> {
    blocking(move || Queries::of(&id)?.read(&schema, &name)).await
}

#[tauri::command]
pub async fn db_query_write(id: String, schema: String, name: String, text: String) -> Result<()> {
    blocking(move || Queries::of(&id)?.write(&schema, &name, &text)).await
}

/// Answers its new name.
#[tauri::command]
pub async fn db_query_rename(id: String, schema: String, name: String, to: String, new: String) -> Result<String> {
    blocking(move || Queries::of(&id)?.rename(&schema, &name, &to, &new)).await
}

#[tauri::command]
pub async fn db_query_remove(id: String, schema: String, name: String) -> Result<()> {
    blocking(move || trash(&Queries::of(&id)?.path(&schema, &name)?)).await
}

#[tauri::command]
pub async fn db_objects(id: String, schema: String, state: State<'_, Databases>) -> Result<Vec<Object>> {
    state.get(&id)?.driver.objects(&schema).await
}

#[tauri::command]
pub async fn db_table(id: String, schema: String, table: String, state: State<'_, Databases>) -> Result<Table> {
    state.get(&id)?.driver.table(&schema, &table).await
}

#[tauri::command]
pub async fn db_page(id: String, key: String, page: Page, state: State<'_, Databases>) -> Result<Rows> {
    state.get(&id)?.driver.page(&key, &page).await
}

#[tauri::command]
pub async fn db_query(id: String, key: String, schema: String, text: String, cursor: Option<usize>, write: bool, state: State<'_, Databases>) -> Result<Rows> {
    state.get(&id)?.driver.query(&key, &schema, &text, cursor, write).await
}

#[tauri::command]
pub async fn db_cell(id: String, key: String, row: usize, column: usize, state: State<'_, Databases>) -> Result<Whole> {
    state.get(&id)?.driver.cell(&key, row, column).await
}

#[tauri::command]
pub async fn db_forget(id: String, key: String, state: State<'_, Databases>) -> Result<()> {
    if let Ok(open) = state.get(&id) {
        open.driver.forget(&key);
    }
    Ok(())
}

#[tauri::command]
pub async fn db_cancel(id: String, lane: Lane, state: State<'_, Databases>) -> Result<()> {
    state.get(&id)?.driver.cancel(lane).await
}
