//! What Brisa keeps of each database, in `mysql.json` next to the settings, and what the project keeps: the paths of
//! `brisa.json`, `DATABASE_URL` in `.env`, the diagram and the file that opens the database.

use super::super::{Databases, Failure, Open, Result, Secrets, blocking, connect, store};
use super::{Conn, MySql, dial, name};
use mysql_async::prelude::Queryable;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use store::{Connection, Keep, Tls};
use tauri::Url;

const FILE: &str = "mysql.json";
/// The table where Brisa and the app write which migrations ran.
pub const RAN: &str = "brisa_migrations";
pub const PREFIX: &str = "my-";

pub fn err(e: impl std::fmt::Display) -> Failure {
    e.to_string().into()
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Env {
    #[default]
    Local,
    Staging,
    Production,
}

/// Each without a value goes by Settings > Databases.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Options {
    pub name: String,
    pub env: Env,
    pub read_only: bool,
    /// Its name is typed before anything changes it.
    pub ask_name: bool,
    /// Seconds for a query that only reads. 0 waits forever.
    pub limit: u32,
    pub refresh: Option<u32>,
    /// Seconds that a change of a table waits for others.
    pub wait: u32,
    pub confirm: String,
    pub before: String,
    pub daily: String,
    pub keep: Option<usize>,
    /// Megabytes. A bigger database is only backed up by hand.
    pub most: u64,
}

impl Default for Options {
    fn default() -> Self {
        let empty = String::new;
        Self {
            name: empty(),
            env: Env::Local,
            read_only: false,
            ask_name: false,
            limit: 30,
            refresh: None,
            wait: 5,
            confirm: empty(),
            before: empty(),
            daily: empty(),
            keep: None,
            most: 500,
        }
    }
}

impl Options {
    pub fn on(own: &str, general: bool) -> bool {
        if own.is_empty() { general } else { own == "on" }
    }
}

/// What Settings > Databases says.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct General {
    pub before: bool,
    pub daily: bool,
    pub keep: usize,
}

pub type Places = BTreeMap<String, (f64, f64)>;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Saved {
    /// Its setup was answered.
    pub ready: bool,
    pub hidden: bool,
    /// Empty goes by the connection.
    pub database: String,
    /// Not made by the project's migrations.
    pub loose: bool,
    pub options: Options,
    /// Where its tables are drawn, when the project does not say.
    pub places: Places,
    pub copy: Option<Copied>,
    /// Why a migration stopped, by its name.
    pub error: Option<(String, String)>,
    pub undo: Option<Undo>,
}

/// A copy to try things on. Only these are ever dropped without asking.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Copied {
    pub of: String,
    pub name: String,
}

/// What takes the last change of the tables back.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Undo {
    pub backup: String,
    /// The migration that it wrote, and its text.
    pub file: String,
    pub text: String,
}

type All = BTreeMap<String, Saved>;
/// One at a time, as each change reads and writes the whole file.
static ALONE: Mutex<()> = Mutex::new(());

pub fn all() -> Result<All> {
    match crate::settings::read(FILE)?.text {
        Some(text) => serde_json::from_str(&text).map_err(|e| format!("{FILE}: {e}").into()),
        None => Ok(All::new()),
    }
}

pub fn change<T>(id: &str, work: impl FnOnce(&mut Saved) -> T) -> Result<T> {
    let _alone = ALONE.lock().unwrap();
    let mut all = all()?;
    let answer = work(all.entry(id.to_owned()).or_default());
    crate::settings::replace(FILE, &serde_json::to_string_pretty(&all).map_err(err)?)?;
    Ok(answer)
}

pub fn drop_saved(id: &str) -> Result<()> {
    let _alone = ALONE.lock().unwrap();
    let mut all = all()?;
    all.remove(id);
    Ok(crate::settings::replace(FILE, &serde_json::to_string_pretty(&all).map_err(err)?)?)
}

/// The connection of `my-<connection>` or `my-<connection>:<database>`.
pub fn connection_of(id: &str) -> &str {
    let id = id.strip_prefix(PREFIX).unwrap_or(id);
    id.split_once(':').map_or(id, |(connection, _)| connection)
}

/// Where a connection leads, before anyone said so.
pub fn guess_env(c: &Connection) -> Env {
    let named = |word: &str| c.name.to_lowercase().contains(word) || c.host.to_lowercase().contains(word);
    if is_here(c) {
        Env::Local
    } else if named("prod") || named("live") {
        Env::Production
    } else {
        Env::Staging
    }
}

pub fn is_here(c: &Connection) -> bool {
    c.ssh.is_none() && matches!(c.host.as_str(), "localhost" | "127.0.0.1" | "::1" | "0.0.0.0")
}

/// As it was saved, or as it starts.
pub fn saved_of(id: &str, c: &Connection) -> Result<Saved> {
    Ok(all()?.remove(id).unwrap_or_else(|| {
        let env = guess_env(c);
        let own = id.split_once(':').map(|(_, database)| database.to_owned());
        Saved {
            database: own.unwrap_or_default(),
            options: Options { env, read_only: env == Env::Production, ask_name: env == Env::Production, ..Options::default() },
            ..Saved::default()
        }
    }))
}

/// One database of an open connection.
#[derive(Clone)]
pub struct Db {
    pub id: String,
    pub root: String,
    pub connection: Connection,
    pub saved: Saved,
    pub database: String,
    /// While they are not in `brisa.json` yet.
    pub given: Option<Paths>,
    open: Arc<Open>,
}

/// So that a card that asks for several things at once does not connect for each.
static OPENING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// The connection of a database, opened if it is not yet.
pub async fn open(state: &Databases, connection: &Connection, typed: Secrets, trusted: Vec<String>) -> Result<Arc<Open>> {
    let _one = OPENING.lock().await;
    if let Some(open) = state.0.lock().unwrap().get(&connection.id) {
        return Ok(open.clone());
    }
    let open = Arc::new(connect(connection.clone(), typed, trusted, connection.keep).await?);
    state.0.lock().unwrap().insert(connection.id.clone(), open.clone());
    Ok(open)
}

/// Connects again when the connection was lost, as after the computer slept.
pub async fn fresh(state: &Databases, connection: &Connection) -> Result<Arc<Open>> {
    let found = open(state, connection, Secrets::default(), vec![]).await?;
    let my = found.driver.mysql().ok_or("This is not a MySQL server.")?;
    if my.alive().await {
        return Ok(found);
    }
    state.0.lock().unwrap().remove(&connection.id);
    open(state, connection, Secrets::default(), vec![]).await
}

pub async fn db(state: &Databases, id: &str) -> Result<Db> {
    let (key, conn) = (id.to_owned(), connection_of(id).to_owned());
    let (root, connection, saved) = blocking(move || {
        let (root, connection) = store::owner(&conn)?;
        let saved = saved_of(&key, &connection)?;
        Ok((root, connection, saved))
    })
    .await?;
    let open = fresh(state, &connection).await?;
    let database = if saved.database.is_empty() { connection.database.clone() } else { saved.database.clone() };
    Ok(Db { id: id.into(), root, connection, saved, database, given: None, open })
}

impl Db {
    pub fn my(&self) -> &MySql {
        self.open.driver.mysql().expect("it was one when it opened")
    }

    /// Its database was chosen.
    pub fn chosen(self) -> Result<Self> {
        if self.database.is_empty() { Err("Choose its database first, with Set Up….".into()) } else { Ok(self) }
    }

    pub fn writable(self) -> Result<Self> {
        if self.saved.options.read_only { Err("Read only, by its Settings.".into()) } else { self.chosen() }
    }

    /// A connection of its own, for what takes long. It only reads.
    pub async fn reader(&self) -> Result<Conn> {
        let mut conn = dial(&self.my().opts).await?;
        if !self.database.is_empty() {
            conn.query_drop(format!("USE {}", name(&self.database))).await?;
        }
        Ok(conn)
    }

    /// One that may change what the server lets it.
    pub async fn writer(&self) -> Result<Conn> {
        let mut conn = self.reader().await?;
        conn.query_drop("SET SESSION TRANSACTION READ WRITE").await?;
        Ok(conn)
    }

    pub fn shown(&self) -> String {
        match &self.saved.copy {
            Some(copy) => format!("Copy of {}", copy.name),
            None if self.saved.options.name.is_empty() => self.connection.name.clone(),
            None => self.saved.options.name.clone(),
        }
    }

    /// Its own folder next to the settings.
    pub fn folder(&self) -> Result<PathBuf> {
        folder(&self.id)
    }

    pub fn paths(&self) -> Paths {
        self.given.clone().unwrap_or_else(|| paths(&self.root))
    }

    /// Next to the project's file for it. Where the project has none, next to the settings.
    pub fn backups(&self) -> Result<PathBuf> {
        if self.saved.loose || self.saved.copy.is_some() || !self.saved.ready {
            return Ok(self.folder()?.join("backups"));
        }
        Ok(beside(&self.root, &self.paths()).join("backups"))
    }

    /// The migrations that were made on this copy.
    pub fn ahead(&self) -> Result<Option<PathBuf>> {
        Ok(if self.saved.copy.is_some() { Some(self.folder()?.join("migrations")) } else { None })
    }

    pub fn places(&self) -> Places {
        let own = self.saved.loose || self.saved.copy.is_some();
        if own && !self.saved.places.is_empty() {
            return self.saved.places.clone();
        }
        if self.saved.loose { Places::new() } else { diagram(&self.root, &self.paths()) }
    }

    pub fn place(&self, places: Places) -> Result<()> {
        if self.saved.loose || self.saved.copy.is_some() || !self.saved.ready {
            let mut all = self.places();
            all.extend(places);
            return change(&self.id, |s| s.places = all);
        }
        draw(&self.root, &self.paths(), places)
    }

    /// Whether the project's `.env` leads here.
    pub fn is_main(&self) -> bool {
        self.saved.copy.is_none() && !self.saved.loose && leads(&self.root, &self.connection, &self.database)
    }
}

pub fn folder(id: &str) -> Result<PathBuf> {
    let safe: String = id.chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '.' }).collect();
    Ok(crate::settings::folder()?.join("mysql").join(safe))
}

/// The folder of the file that opens the database, where its queries and backups are too.
pub fn beside(root: &str, paths: &Paths) -> PathBuf {
    let app = Path::new(root).join(&paths.app);
    app.parent().map_or_else(|| PathBuf::from(root), Path::to_path_buf)
}

/// Where the project has its code, from its root.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Paths {
    pub migrations: String,
    pub app: String,
}

impl Default for Paths {
    fn default() -> Self {
        Self { migrations: "db/migrations".into(), app: "db/mod.ts".into() }
    }
}

/// `brisa.json` comes with the project, so a path of it may not lead out.
pub fn inside(path: &str) -> bool {
    let plain = |part: &str| !part.is_empty() && part != "." && part != ".." && !part.contains([':', '\0']);
    !path.contains('\\') && path.split('/').all(plain) && !path.starts_with(".git/") && path != ".git"
}

impl Paths {
    pub fn check(&self) -> Result<()> {
        if let Some(bad) = [&self.migrations, &self.app].into_iter().find(|p| !inside(p)) {
            return Err(format!("{bad} is not a path inside the project.").into());
        }
        if ![".ts", ".js", ".mjs", ".mts"].iter().any(|end| self.app.ends_with(end)) {
            return Err("Opened by has to be a .ts or .js file.".into());
        }
        Ok(())
    }
}

pub fn read_json(path: &Path) -> Option<serde_json::Value> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str(&crate::toolchain::jsonc::strip(&text)).ok()
}

pub fn paths(root: &str) -> Paths {
    let own = read_json(&Path::new(root).join("brisa.json")).and_then(|v| v.get("mysql").cloned());
    let found: Paths = own.and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default();
    if found.check().is_ok() { found } else { Paths::default() }
}

fn write(path: &Path, text: &str) -> Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder).map_err(err)?;
    }
    crate::files::write_synced(path, text).map_err(|e| format!("{}: {e}", path.display()).into())
}

fn diagram(root: &str, paths: &Paths) -> Places {
    let text = fs::read_to_string(beside(root, paths).join("diagram.json")).unwrap_or_default();
    serde_json::from_str(&text).unwrap_or_default()
}

/// A line for each table, so that two people who move two of them do not clash.
pub fn draw(root: &str, paths: &Paths, places: Places) -> Result<()> {
    let mut all = diagram(root, paths);
    all.extend(places);
    let line = |(table, (x, y)): (&String, &(f64, f64))| format!("  {}: [{}, {}]", serde_json::Value::from(table.as_str()), x.round(), y.round());
    let text = format!("{{\n{}\n}}\n", all.iter().map(line).collect::<Vec<_>>().join(",\n"));
    write(&beside(root, paths).join("diagram.json"), &text)
}

/// Adds a line to an ignore file, if it lacks it.
pub fn ignore(file: &Path, line: &str) -> Result<()> {
    let old = fs::read_to_string(file).unwrap_or_default();
    if old.lines().any(|l| l.trim() == line) {
        return Ok(());
    }
    let gap = if old.is_empty() || old.ends_with('\n') { "" } else { "\n" };
    write(file, &format!("{old}{gap}{line}\n"))
}

// The app's own connection.

fn unquoted(value: &str) -> &str {
    let value = value.trim();
    let quoted = |q: char| value.strip_prefix(q).and_then(|v| v.split_once(q)).map(|(v, _)| v);
    quoted('"').or_else(|| quoted('\'')).unwrap_or_else(|| value.split(" #").next().unwrap_or_default().trim())
}

/// The variables of `.env`.
pub fn variables(root: &str) -> BTreeMap<String, String> {
    let text = fs::read_to_string(Path::new(root).join(".env")).unwrap_or_default();
    let line = |l: &str| {
        let (key, value) = l.trim().strip_prefix("export ").unwrap_or(l.trim()).split_once('=')?;
        (!key.starts_with('#')).then(|| (key.trim().to_owned(), unquoted(value).to_owned()))
    };
    text.lines().filter_map(line).collect()
}

const URL: &str = "DATABASE_URL";

pub fn app_url(root: &str) -> Option<Url> {
    Url::parse(variables(root).get(URL)?).ok().filter(|u| matches!(u.scheme(), "mysql" | "mariadb"))
}

fn same_host(a: &str, b: &str) -> bool {
    let here = |h: &str| matches!(h, "localhost" | "127.0.0.1" | "::1" | "[::1]");
    a.eq_ignore_ascii_case(b) || (here(a) && here(b))
}

pub fn leads(root: &str, c: &Connection, database: &str) -> bool {
    app_url(root).is_some_and(|url| {
        let path = decode(url.path().trim_start_matches('/'));
        c.ssh.is_none() && same_host(url.host_str().unwrap_or_default(), &c.host) && url.port().unwrap_or(3306) == c.port && path == database && !database.is_empty()
    })
}

/// `%41` as `A`.
pub fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut all = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = (bytes[i] == b'%').then(|| text.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())).flatten();
        all.push(hex.unwrap_or(bytes[i]));
        i += if hex.is_some() { 3 } else { 1 };
    }
    String::from_utf8_lossy(&all).into_owned()
}

fn git(root: &str, args: &[&str]) -> bool {
    let done = crate::spawn::command("git").arg("-C").arg(root).args(args).output();
    done.is_ok_and(|o| o.status.success())
}

/// Makes git leave `.env` alone. False when it has it already, so nothing secret may go there.
pub fn env_is_private(root: &str) -> Result<bool> {
    if git(root, &["rev-parse", "--is-inside-work-tree"]) {
        if git(root, &["ls-files", "--error-unmatch", ".env"]) {
            return Ok(false);
        }
        if !git(root, &["check-ignore", "-q", ".env"]) {
            ignore(&Path::new(root).join(".gitignore"), ".env")?;
        }
    }
    Ok(true)
}

/// Writes `DATABASE_URL`, with the password, to `.env`. Never to one that git keeps.
pub fn use_in_app(root: &str, c: &Connection, database: &str, password: Option<&str>) -> Result<()> {
    // It may have more to say, for the program that reads it.
    if leads(root, c, database) && app_url(root).is_some_and(|url| decode(url.username()) == c.user) {
        return Ok(());
    }
    if c.ssh.is_some() {
        return Err("The app cannot use a connection that goes through Brisa's SSH tunnel. Set its DATABASE_URL yourself.".into());
    }
    if !env_is_private(root)? {
        return Err("Git keeps the .env of this project, so Brisa does not write a password there. Set DATABASE_URL yourself.".into());
    }
    let mut url = Url::parse("mysql://localhost").map_err(err)?;
    let bad = |()| Failure::from("This connection cannot be written as an address.");
    url.set_host(Some(if c.host.contains(':') { format!("[{}]", c.host) } else { c.host.clone() }.as_str())).map_err(err)?;
    url.set_username(&c.user).map_err(bad)?;
    url.set_password(password.filter(|p| !p.is_empty())).map_err(bad)?;
    url.set_port(Some(c.port)).map_err(bad)?;
    url.path_segments_mut().map_err(bad)?.clear().push(database);
    match c.tls {
        // Else mysql2 does not send the password to MySQL 8 without encryption.
        Tls::Off => url.query_pairs_mut().append_pair("allowPublicKeyRetrieval", "true"),
        Tls::On => url.query_pairs_mut().append_pair("ssl", r#"{"rejectUnauthorized":false}"#),
        Tls::Verify => url.query_pairs_mut().append_pair("ssl", "{}"),
    };
    let file = Path::new(root).join(".env");
    let old = fs::read_to_string(&file).unwrap_or_default();
    let is = |l: &str| l.trim().trim_start_matches("export ").split_once('=').is_some_and(|(key, _)| key.trim() == URL);
    let new = format!("{URL}=\"{url}\"");
    let mut lines: Vec<&str> = old.lines().collect();
    match lines.iter().position(|l| is(l)) {
        Some(i) => lines[i] = &new,
        None => lines.push(&new),
    }
    write(&file, &(lines.join("\n") + "\n"))
}

pub async fn password(c: &Connection) -> Result<Option<String>> {
    let (id, keep) = (c.id.clone(), c.keep);
    if keep == Keep::None {
        return Ok(None);
    }
    blocking(move || store::secret(&id, store::Secret::Database, keep)).await
}

/// How a file of the project names a folder: `./migrations/`.
fn from(file: &str, to: &str) -> String {
    let mut a: Vec<&str> = file.split('/').collect();
    a.pop();
    let mut b: Vec<&str> = to.split('/').collect();
    while a.first().is_some_and(|x| b.first() == Some(x)) && b.len() > 1 {
        a.remove(0);
        b.remove(0);
    }
    format!("{}{}/", if a.is_empty() { "./".into() } else { "../".repeat(a.len()) }, b.join("/"))
}

/// The file that the app imports. `None` where the project has no JavaScript.
pub fn app_text(root: &str, paths: &Paths) -> Option<String> {
    let has = |names: &[&str]| names.iter().any(|n| Path::new(root).join(n).is_file());
    let driver = if has(&["deno.json", "deno.jsonc"]) { "npm:mysql2@^3/promise" } else if has(&["package.json"]) { "mysql2/promise" } else { return None };
    let text = include_str!("app.ts.txt").replace("$DRIVER", driver).replace("$MIGRATIONS", &from(&paths.app, &paths.migrations));
    let typed = paths.app.ends_with("ts");
    Some(if typed { text } else { text.replace("<mysql.RowDataPacket[]>", "") })
}

/// Writes the files that a database with migrations has in its project, those that are not there.
pub fn write_app(root: &str, paths: &Paths) -> Result<()> {
    fs::create_dir_all(Path::new(root).join(&paths.migrations)).map_err(err)?;
    ignore(&beside(root, paths).join(".gitignore"), "backups/")?;
    let file = Path::new(root).join(&paths.app);
    match app_text(root, paths) {
        Some(text) if !file.exists() => write(&file, &text),
        _ => Ok(()),
    }
}

/// Moves the project's files to other paths. What Brisa wrote goes on finding the migrations.
pub fn move_files(root: &str, old: &Paths, new: &Paths) -> Result<()> {
    new.check()?;
    let at = |path: &str| Path::new(root).join(path);
    let shift = |a: &Path, b: &Path| -> Result<()> {
        if a == b || !a.exists() || b.exists() {
            return Ok(());
        }
        fs::create_dir_all(b.parent().unwrap_or(b)).map_err(err)?;
        fs::rename(a, b).map_err(|e| format!("{}: {e}", a.display()).into())
    };
    let ours = fs::read_to_string(at(&old.app)).ok().filter(|text| Some(text) == app_text(root, old).as_ref()).is_some();
    let link = (from(&old.app, &old.migrations), from(&new.app, &new.migrations));
    shift(&at(&old.migrations), &at(&new.migrations))?;
    let moved = !at(&new.app).exists();
    let (a, b) = (beside(root, old), beside(root, new));
    if moved {
        for name in ["queries", "backups", "diagram.json"] {
            shift(&a.join(name), &b.join(name))?;
        }
    }
    shift(&at(&old.app), &at(&new.app))?;
    ignore(&b.join(".gitignore"), "backups/")?;
    let file = at(&new.app);
    if ours && moved || old.app == new.app && ours {
        return write(&file, &app_text(root, new).unwrap_or_default());
    }
    if let Ok(text) = fs::read_to_string(&file) && (moved || old.app == new.app) && text.contains(&link.0) {
        return write(&file, &text.replace(&link.0, &link.1));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_stay_inside_the_project() {
        for good in ["db/migrations", "a", "src/my db/x.ts", "@app/db"] {
            assert!(inside(good), "{good}");
        }
        for bad in ["", "/etc", "../x", "a/../../b", "a//b", "C:/x", "a\\b", ".git/hooks", "."] {
            assert!(!inside(bad), "{bad}");
        }
    }

    #[test]
    fn imports_go_from_a_file_to_a_folder() {
        assert_eq!(from("db/mod.ts", "db/migrations"), "./migrations/");
        assert_eq!(from("mod.ts", "db/migrations"), "./db/migrations/");
        assert_eq!(from("src/a/mod.ts", "db/m"), "../../db/m/");
        assert_eq!(from("db/x/mod.ts", "db"), "../../db/");
    }

    #[test]
    fn values_of_env_files() {
        assert_eq!((unquoted(" \"a b\" # c"), unquoted("a # b"), unquoted("'x'")), ("a b", "a", "x"));
        assert_eq!((decode("a%20b%zz"), decode("%F0%9F%8C%8A")), ("a b%zz".into(), "🌊".into()));
    }
}
