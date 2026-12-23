//! The commands of the MySQL databases in the panel. A database is `my-<connection>`, or `my-<connection>:<database>` for
//! another one of the same server. See docs/database-mysql.md.

use super::super::{Change, Databases, Failure, Lane, Page, Result, Rows, Secrets, blocking, store};
use super::{
    SYSTEM, answer, dump, find,
    migrations::{self, Applied, Elsewhere, Migration, Stopped, Wanted},
    name,
    place::{self, Copied, Db, Env, General, Options, PREFIX, Paths, Places, Saved, err},
    rows, server, tables,
};
use mysql_async::prelude::Queryable;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    path::Path,
    sync::{Mutex, PoisonError},
    time::{Duration, Instant, UNIX_EPOCH},
};
use store::{Connection, Keep, Secret, Tls};
use tauri::{AppHandle, Emitter, Runtime, State};

/// The databases that are being changed as a whole. Two of these at once would undo each other.
static BUSY: Mutex<Option<HashSet<String>>> = Mutex::new(None);

struct Alone(String);
impl Alone {
    fn on(id: &str) -> Result<Self> {
        let mut busy = BUSY.lock().unwrap_or_else(PoisonError::into_inner);
        if busy.get_or_insert_default().insert(id.into()) { Ok(Self(id.into())) } else { Err("Brisa is still working on this database. Try again in a moment.".into()) }
    }
}
impl Drop for Alone {
    fn drop(&mut self) {
        if let Some(busy) = BUSY.lock().unwrap_or_else(PoisonError::into_inner).as_mut() {
            busy.remove(&self.0);
        }
    }
}

type Open<'a> = State<'a, Databases>;

/// Servers that the project names in its files, and that are not in the list.
#[tauri::command]
pub async fn mysql_find(root: String) -> Result<Vec<find::Found>> {
    blocking(move || find::find(&root)).await
}

async fn try_open(state: &Databases, connection: &Connection, password: &str) -> Result<()> {
    let typed = Secrets { password: Some(password.into()), ssh: None };
    place::open(state, connection, typed, vec![]).await.map(drop)
}

/// Adds one of them, and starts its container if it has one. Answers its database.
#[tauri::command]
pub async fn mysql_choose(root: String, found: String, id: String, state: Open<'_>) -> Result<String> {
    let folder = root.clone();
    let one = blocking(move || find::find(&folder)?.into_iter().find(|f| f.id == found).ok_or_else(|| "It is no longer there.".into())).await?;
    if let Some((file, service)) = one.service.clone() {
        crate::docker::compose_action(file, "up".into(), Some(service)).await?;
    }
    let mut connection = Connection { id, ..one.connection };
    // A new container takes a while to make its files.
    let until = Instant::now() + Duration::from_secs(if one.service.is_some() { 90 } else { 0 });
    let asks = loop {
        match try_open(&state, &connection, &one.password).await {
            Ok(()) => break false,
            // While it makes its files it knows no users.
            Err(Failure::Password { .. }) if Instant::now() >= until || one.service.is_none() => break true,
            Err(Failure::Message { message }) if message.to_lowercase().contains("ssl") && connection.tls == Tls::On && place::is_here(&connection) => connection.tls = Tls::Off,
            Err(e) if Instant::now() >= until => return Err(e),
            Err(_) => tokio::time::sleep(Duration::from_secs(1)).await,
        }
    };
    let answer = format!("{PREFIX}{}", connection.id);
    blocking(move || {
        if store::no_keychain().is_some() {
            connection.keep = Keep::None;
        }
        let password = Some(one.password).filter(|p| !asks && !p.is_empty());
        store::put(&root, connection, [(Secret::Database, password), (Secret::Ssh, None)]).map(drop)
    })
    .await?;
    Ok(answer)
}

#[derive(Debug, Serialize)]
pub struct Listed {
    id: String,
    /// The connection, for `db_open` and the rest.
    connection: String,
    name: String,
    detail: String,
    database: String,
    main: bool,
    copy: bool,
    env: Env,
    closed: bool,
    ready: bool,
}

/// The databases of a project. It connects to none.
#[tauri::command]
pub async fn mysql_databases(root: String, state: Open<'_>) -> Result<Vec<Listed>> {
    let open: HashSet<String> = state.0.lock().unwrap().keys().cloned().collect();
    blocking(move || {
        let saved = place::all()?;
        let mut out = Vec::new();
        for c in store::list(&root)? {
            let own = format!("{PREFIX}{}", c.id);
            let more = format!("{own}:");
            for id in std::iter::once(&own).chain(saved.keys().filter(|id| id.starts_with(&more))) {
                let s = place::saved_of(id, &c)?;
                if s.hidden {
                    continue;
                }
                let database = if s.database.is_empty() { c.database.clone() } else { s.database.clone() };
                let called = if s.options.name.is_empty() { c.name.clone() } else { s.options.name.clone() };
                out.push(Listed {
                    id: id.clone(),
                    connection: c.id.clone(),
                    name: s.copy.as_ref().map_or(called, |copy| format!("Copy of {}", copy.name)),
                    detail: if database.is_empty() { c.host.clone() } else { database.clone() },
                    main: s.copy.is_none() && !s.loose && place::leads(&root, &c, &database),
                    copy: s.copy.is_some(),
                    env: s.options.env,
                    closed: !open.contains(&c.id),
                    ready: s.ready,
                    database,
                });
            }
        }
        Ok(out)
    })
    .await
}

#[derive(Debug, Serialize)]
pub struct Server {
    host: String,
    port: u16,
    user: String,
    tls: Tls,
    ssh: Option<store::Ssh>,
    name: String,
    version: String,
    keep: Keep,
}

#[derive(Debug, Serialize)]
pub struct Project {
    structure: tables::Structure,
    migrations: Vec<Migration>,
    elsewhere: Vec<Elsewhere>,
    stopped: Option<Stopped>,
    undo: bool,
    places: Places,
    paths: Paths,
    options: Options,
    database: String,
    others: Vec<String>,
    server: Server,
    connection: String,
    ready: bool,
    loose: bool,
    main: bool,
    /// The project has migrations.
    own: bool,
    copy: Option<String>,
    /// The copy has migrations that the project does not.
    ahead: bool,
    size: u64,
    backups: String,
}

async fn databases(conn: &mut super::Conn) -> Result<Vec<String>> {
    let all: Vec<String> = conn.query("SHOW DATABASES").await?;
    Ok(all.into_iter().filter(|d| !SYSTEM.contains(&d.to_lowercase().as_str())).collect())
}

/// All that the diagram and the tabs show of a database.
#[tauri::command]
pub async fn mysql_project<R: Runtime>(id: String, general: General, app: AppHandle<R>, state: Open<'_>) -> Result<Project> {
    let db = place::db(&state, &id).await?;
    let mut conn = db.reader().await?;
    tables::live(&mut conn).await;
    let structure = if db.database.is_empty() { tables::Structure::default() } else { tables::read(&mut conn, &db.database).await? };
    let ran = if db.database.is_empty() { migrations::State::default() } else { migrations::state(&mut conn, &db).await? };
    let others = databases(&mut conn).await?.into_iter().filter(|d| *d != db.database).collect();
    let version = server::version(&mut conn).await?;
    let _ = conn.disconnect().await;
    if db.saved.ready && !db.saved.options.read_only {
        daily(app, db.clone(), general);
    }
    let c = &db.connection;
    Ok(Project {
        size: structure.tables.iter().map(|t| t.data + t.index).sum(),
        structure,
        migrations: ran.migrations,
        elsewhere: ran.elsewhere,
        stopped: ran.stopped,
        undo: db.saved.undo.is_some(),
        places: db.places(),
        paths: db.paths(),
        options: db.saved.options.clone(),
        database: db.database.clone(),
        others,
        server: Server { host: c.host.clone(), port: c.port, user: c.user.clone(), tls: c.tls, ssh: c.ssh.clone(), name: c.name.clone(), version, keep: c.keep },
        connection: c.id.clone(),
        ready: db.saved.ready,
        loose: db.saved.loose,
        main: db.is_main(),
        own: migrations::count(&db.root, &db.paths().migrations) > 0,
        copy: db.saved.copy.as_ref().map(|c| c.name.clone()),
        ahead: migrations::is_ahead(&db),
        backups: db.backups()?.to_string_lossy().into_owned(),
    })
}

/// Backs up in the background, once a day. Looks again after an hour, whatever happened.
fn daily<R: Runtime>(app: AppHandle<R>, db: Db, general: General) {
    static LAST: Mutex<Option<HashMap<String, Instant>>> = Mutex::new(None);
    {
        let mut last = LAST.lock().unwrap_or_else(PoisonError::into_inner);
        let last = last.get_or_insert_default();
        if last.get(&db.id).is_some_and(|t| t.elapsed() < Duration::from_secs(3600)) {
            return;
        }
        last.insert(db.id.clone(), Instant::now());
    }
    tauri::async_runtime::spawn(async move {
        let Ok(_alone) = Alone::on(&db.id) else { return };
        match dump::daily(&db, general).await {
            Ok(true) => _ = app.emit("mysql-backup", &db.id),
            Ok(false) => {}
            Err(e) => eprintln!("The daily backup of {}: {}", db.shown(), migrations::said(e)),
        }
    });
}

#[derive(Debug, Serialize)]
pub struct Filled {
    name: String,
    tables: u64,
}

/// What the setup starts from.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Guess {
    server: String,
    host: String,
    version: String,
    ready: bool,
    database: String,
    databases: Vec<Filled>,
    options: Options,
    paths: Paths,
    migrations_in: usize,
    found: find::Code,
    /// `.env` names a database that is not this one.
    taken: bool,
    /// The app can reach it.
    reachable: bool,
}

#[tauri::command]
pub async fn mysql_guess(id: String, state: Open<'_>) -> Result<Guess> {
    let mut db = place::db(&state, &id).await?;
    let version = {
        // The one of the connection may be gone.
        let database = std::mem::take(&mut db.database);
        let conn = &mut db.reader().await?;
        db.database = database;
        let sizes: Vec<(String, u64)> = conn.query("SELECT TABLE_SCHEMA, COUNT(*) FROM information_schema.TABLES GROUP BY TABLE_SCHEMA").await?;
        (server::version(conn).await?, databases(conn).await?, sizes)
    };
    let (version, all, sizes) = version;
    let count = |name: &String| sizes.iter().find(|(n, _)| n == name).map_or(0, |(_, n)| *n);
    let databases: Vec<_> = all.iter().map(|name| Filled { name: name.clone(), tables: count(name) }).collect();
    blocking(move || {
        let found = find::code(&db.root);
        let mut paths = db.paths();
        // Another kind of database may have the usual place.
        if paths == Paths::default() && !found.app.contains(&paths.app) && std::path::Path::new(&db.root).join(&paths.app).exists() {
            paths = Paths { migrations: "db/mysql/migrations".into(), app: "db/mysql/mod.ts".into() };
        }
        let url = place::app_url(&db.root);
                Ok(Guess {
            server: db.connection.name.clone(),
            host: db.connection.host.clone(),
            version,
            ready: db.saved.ready || id.contains(':'),
            database: Some(db.database.clone()).filter(|d| !d.is_empty()).or(databases.first().map(|d| d.name.clone())).unwrap_or_default(),
            options: db.saved.options.clone(),
            migrations_in: migrations::count(&db.root, &paths.migrations),
            found,
            taken: url.is_some() && !databases.iter().map(|d| &d.name).chain([&db.database]).any(|d| place::leads(&db.root, &db.connection, d)),
            reachable: db.connection.ssh.is_none(),
            paths,
            databases,
        })
    })
    .await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Way {
    /// The project's migrations make and change it.
    Migrations,
    /// Its tables become the first one.
    Adopt,
    /// Without any.
    Direct,
}

#[derive(Debug, Deserialize)]
pub struct Setup {
    database: String,
    create: bool,
    way: Way,
    paths: Paths,
    /// Writes `DATABASE_URL`.
    #[serde(rename = "use")]
    uses: bool,
    options: Options,
    /// For the name of the first migration.
    day: String,
}

#[tauri::command]
pub async fn mysql_setup(id: String, setup: Setup, state: Open<'_>) -> Result<()> {
    let _alone = Alone::on(&id)?;
    setup.paths.check()?;
    if setup.database.is_empty() || (setup.create && !setup.database.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')) {
        return Err("The name of a database has letters, numbers and _.".into());
    }
    if !plain_day(&setup.day) {
        return Err("This is not a day.".into());
    }
    let mut db = place::db(&state, &id).await?;
    db.database = String::new();
    let mut conn = db.writer().await?;
    if setup.create {
        let made = conn.query_drop(format!("CREATE DATABASE {} CHARACTER SET utf8mb4", name(&setup.database))).await;
        made.map_err(|e| match Failure::from(e) {
            Failure::Message { message } => format!("{message} Create it in another way, and choose it here.").into(),
            e => e,
        })?;
    }
    let _ = conn.disconnect().await;
    db.database = setup.database.clone();
    db.given = Some(setup.paths.clone());
    db.saved = Saved { ready: true, database: setup.database, loose: matches!(setup.way, Way::Direct), options: setup.options, ..db.saved };
    match setup.way {
        Way::Adopt => migrations::adopt(&db, &setup.day).await?,
        Way::Migrations => place::write_app(&db.root, &db.paths())?,
        Way::Direct => {}
    }
    if setup.uses && !db.saved.loose {
        use_in_app(&db).await?;
    }
    place::change(&id, |s| *s = db.saved)
}

fn plain_day(day: &str) -> bool {
    day.len() == 10 && day.bytes().all(|b| b.is_ascii_digit() || b == b'-')
}

async fn use_in_app(db: &Db) -> Result<()> {
    let password = match place::password(&db.connection).await? {
        Some(password) => Some(password),
        // It was typed for this session only.
        None => db.my().opts.pass().map(str::to_owned),
    };
    place::use_in_app(&db.root, &db.connection, &db.database, password.as_deref())
}

/// The project's `.env` leads to this database from now on.
#[tauri::command]
pub async fn mysql_default(id: String, state: Open<'_>) -> Result<()> {
    let db = place::db(&state, &id).await?.chosen()?;
    use_in_app(&db).await
}

/// Another database of the same server joins the list. Answers its id.
#[tauri::command]
pub async fn mysql_other(id: String, database: String, state: Open<'_>) -> Result<String> {
    let db = place::db(&state, &id).await?;
    let own = format!("{PREFIX}{}", db.connection.id);
    let to = if place::saved_of(&own, &db.connection)?.database == database { own } else { format!("{own}:{database}") };
    place::change(&to, |s| {
        if !s.ready {
            s.database = database;
            s.options = Options { name: String::new(), ..db.saved.options.clone() };
        }
        s.hidden = false;
    })?;
    Ok(to)
}

/// Takes a database off the list. Its connection goes when it was the last one of it. A copy is deleted.
#[tauri::command]
pub async fn mysql_forget(id: String, state: Open<'_>) -> Result<()> {
    let _alone = Alone::on(&id)?;
    let connection = place::connection_of(&id).to_owned();
    let own = format!("{PREFIX}{connection}");
    let all = place::all()?;
    if all.get(&id).is_some_and(|s| s.copy.is_some()) {
        drop_copy(&state, &id).await?;
        return Ok(());
    }
    let more = format!("{own}:");
    let shown = |key: &str| all.get(key).is_none_or(|s| !s.hidden);
    let others = (id != own && shown(&own)) || all.iter().any(|(key, s)| key.starts_with(&more) && *key != id && !s.hidden);
    if others {
        return place::change(&id, |s| s.hidden = true);
    }
    let folders: Vec<_> = all.keys().filter(|key| **key == own || key.starts_with(&more)).cloned().collect();
    let (root, _) = store::owner(&connection)?;
    super::super::db_remove(root, connection, state).await?;
    blocking(move || {
        for key in folders {
            let folder = place::folder(&key)?;
            if folder.exists() {
                crate::files::to_trash(&folder)?;
            }
            place::drop_saved(&key)?;
        }
        Ok(())
    })
    .await
}

/// Only what `mysql_copy` made.
async fn drop_copy(state: &Databases, id: &str) -> Result<()> {
    let db = place::db(state, id).await?;
    if db.saved.copy.is_none() || db.database.is_empty() {
        return Err("This is not a copy.".into());
    }
    let mut conn = db.writer().await?;
    conn.query_drop(format!("DROP DATABASE IF EXISTS {}", name(&db.database))).await?;
    let _ = conn.disconnect().await;
    let _ = fs::remove_dir_all(db.folder()?);
    place::drop_saved(id)
}

#[derive(Debug, Serialize)]
pub struct Paged {
    #[serde(flatten)]
    rows: Rows,
    how: String,
}

/// `key` names the rows for `db_cell`, `db_hold` and `db_export`, with the id of the connection.
#[tauri::command]
pub async fn mysql_rows(id: String, key: String, table: String, filter: String, order: String, offset: u64, state: Open<'_>) -> Result<Paged> {
    let db = place::db(&state, &id).await?.chosen()?;
    let page = Page { schema: db.database.clone(), table: table.clone(), filter: filter.clone(), order, offset };
    let rows = super::super::Driver::page(db.my(), &key, &page).await?;
    // It only tells more. A filter that is wrong failed above.
    let how = with_browse(&db, &table, &filter).await.unwrap_or_default();
    Ok(Paged { rows, how })
}

async fn with_browse(db: &Db, table: &str, filter: &str) -> Result<String> {
    let my = db.my();
    super::with!(my.browse, |conn| rows::how(conn, db, table, filter))
}

/// Saves rows that `db_hold` holds.
#[tauri::command]
pub async fn mysql_save(id: String, key: String, changes: Vec<Change>, state: Open<'_>) -> Result<usize> {
    let db = place::db(&state, &id).await?.writable()?;
    super::super::Driver::apply(db.my(), &key, &changes).await
}

type Cells = BTreeMap<String, Option<String>>;

#[tauri::command]
pub async fn mysql_insert(id: String, table: String, cells: Cells, state: Open<'_>) -> Result<Option<String>> {
    rows::insert(&place::db(&state, &id).await?.writable()?, &table, &cells).await
}

#[tauri::command]
pub async fn mysql_refs(id: String, table: String, key: String, state: Open<'_>) -> Result<Vec<rows::Ref>> {
    let db = place::db(&state, &id).await?;
    let my = db.my();
    super::with!(my.browse, |conn| rows::refs(conn, &db, &table, &key))
}

#[tauri::command]
pub async fn mysql_try_delete(id: String, table: String, key: String, state: Open<'_>) -> Result<rows::Tried> {
    rows::try_delete(&place::db(&state, &id).await?.writable()?, &table, &key).await
}

#[tauri::command]
pub async fn mysql_delete(id: String, table: String, key: String, state: Open<'_>) -> Result<()> {
    rows::delete(&place::db(&state, &id).await?.writable()?, &table, &key).await
}

#[tauri::command]
pub async fn mysql_names(id: String, table: String, state: Open<'_>) -> Result<Vec<rows::Named>> {
    let db = place::db(&state, &id).await?;
    let my = db.my();
    super::with!(my.browse, |conn| rows::names(conn, &db, &table))
}

/// Runs statements, all or none. `values` are for the `:names` in them.
#[tauri::command]
pub async fn mysql_run(id: String, key: String, text: String, values: HashMap<String, String>, write: bool, state: Open<'_>) -> Result<answer::Answer> {
    let db = place::db(&state, &id).await?.chosen()?;
    let db = if write { db.writable()? } else { db };
    db.my().batch(&key, &db.database, &answer::bind(&text, &values), write, db.saved.options.limit).await
}

#[tauri::command]
pub async fn mysql_end(id: String, state: Open<'_>) -> Result<()> {
    let open = state.get(place::connection_of(&id))?;
    open.driver.cancel(Lane::Query).await
}

/// Changes when the rows or the tables do. It never opens a connection.
#[tauri::command]
pub async fn mysql_version(id: String, state: Open<'_>) -> Result<String> {
    state.get(place::connection_of(&id))?;
    let db = place::db(&state, &id).await?;
    let my = db.my();
    super::with!(my.browse, |conn| rows::version(conn, &db))
}

/// Changes when the files that it goes by do.
#[tauri::command]
pub async fn mysql_stamp(id: String) -> Result<String> {
    blocking(move || {
        let (root, _) = store::owner(place::connection_of(&id))?;
        let paths = place::paths(&root);
        let folders = [Path::new(&root).join(&paths.migrations), place::folder(&id)?.join("migrations")];
        let mut files: Vec<_> = ["brisa.json", ".env", &paths.app].iter().map(|f| Path::new(&root).join(f)).collect();
        files.push(place::beside(&root, &paths).join("diagram.json"));
        for folder in &folders {
            files.extend(fs::read_dir(folder).into_iter().flatten().flatten().map(|e| e.path()));
        }
        files.sort();
        let one = |f: &std::path::PathBuf| {
            let meta = fs::metadata(f).ok()?;
            let at = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_nanos();
            Some(format!("{} {at} {}", f.display(), meta.len()))
        };
        Ok(files.iter().filter_map(one).collect::<Vec<_>>().join("\n"))
    })
    .await
}

#[tauri::command]
pub async fn mysql_place(id: String, places: Places, state: Open<'_>) -> Result<()> {
    let db = place::db(&state, &id).await?;
    blocking(move || db.place(places)).await
}

#[tauri::command]
pub async fn mysql_check(id: String, questions: Vec<rows::Question>, state: Open<'_>) -> Result<BTreeMap<String, rows::Checked>> {
    rows::check(&place::db(&state, &id).await?.chosen()?, questions).await
}

#[tauri::command]
pub async fn mysql_apply(id: String, name: String, code: String, places: Places, general: General, state: Open<'_>) -> Result<Applied> {
    let _alone = Alone::on(&id)?;
    migrations::apply(&place::db(&state, &id).await?.writable()?, Wanted { name: &name, code: &code, places }, general).await
}

#[tauri::command]
pub async fn mysql_undo(id: String, general: General, state: Open<'_>) -> Result<()> {
    let _alone = Alone::on(&id)?;
    migrations::undo(&place::db(&state, &id).await?.writable()?, general).await
}

#[derive(Debug, Serialize)]
pub struct Migrated {
    took: u64,
    backup: bool,
}

#[tauri::command]
pub async fn mysql_migrate(id: String, up_to: Option<String>, general: General, state: Open<'_>) -> Result<Migrated> {
    let _alone = Alone::on(&id)?;
    let (took, backup) = migrations::migrate(&place::db(&state, &id).await?.writable()?, up_to.as_deref(), general).await?;
    Ok(Migrated { took, backup })
}

/// The tables of a database without migrations become the project's first one.
#[tauri::command]
pub async fn mysql_adopt(id: String, day: String, state: Open<'_>) -> Result<()> {
    let _alone = Alone::on(&id)?;
    if !plain_day(&day) {
        return Err("This is not a day.".into());
    }
    let mut db = place::db(&state, &id).await?.writable()?;
    db.saved.loose = false;
    migrations::adopt(&db, &day).await?;
    place::change(&id, |s| (s.loose, s.undo) = (false, None))
}

/// A copy of a database, or of one of its backups, on this computer. Answers its id.
#[tauri::command]
pub async fn mysql_copy(id: String, backup: Option<String>, state: Open<'_>) -> Result<String> {
    let _alone = Alone::on(&id)?;
    let db = place::db(&state, &id).await?.chosen()?;
    let of = db.clone();
    let here = blocking(move || {
        // Never on a server that others use.
        let local = |c: &Connection| place::saved_of(&format!("{PREFIX}{}", c.id), c).is_ok_and(|s| s.options.env == Env::Local) && place::guess_env(c) == Env::Local;
        if local(&of.connection) {
            return Ok(of.connection);
        }
        store::list(&of.root)?.into_iter().find(local).ok_or_else(|| "A copy goes to a MySQL server on this computer, and this project has none in the list. Add one first.".into())
    })
    .await?;
    let temporary = db.folder()?.join("copy.sql.gz");
    let file = match &backup {
        Some(name) => dump::found(&db, name)?,
        None => {
            fs::create_dir_all(db.folder()?).map_err(err)?;
            dump::write_file(&db, &temporary, None).await?;
            temporary.clone()
        }
    };
    let done = load_copy(&state, &db, &here, &file).await;
    let _ = fs::remove_file(temporary);
    done
}

async fn load_copy(state: &Databases, db: &Db, here: &Connection, file: &Path) -> Result<String> {
    let open = place::fresh(state, here).await?;
    let my = open.driver.mysql().ok_or("This is not a MySQL server.")?;
    let mut conn = super::dial(&my.opts).await?;
    conn.query_drop("SET SESSION TRANSACTION READ WRITE").await?;
    let base = db.saved.copy.as_ref().map_or(&db.database, |_| &db.database).trim_end_matches("_copy").to_owned();
    let made = dump::new_database(&mut conn, &format!("{base}_copy")).await?;
    let _ = conn.disconnect().await;
    let id = format!("{PREFIX}{}:{made}", here.id);
    let options = Options { name: String::new(), env: Env::Local, read_only: false, ask_name: false, ..db.saved.options.clone() };
    let copy = Copied { of: db.id.clone(), name: db.shown() };
    let places = db.places();
    let loose = db.saved.loose || !db.saved.ready;
    place::change(&id, |s| *s = Saved { ready: true, database: made, loose, options, places, copy: Some(copy), ..Saved::default() })?;
    let loaded = async { dump::read_file(&place::db(state, &id).await?, file, false).await }.await;
    if let Err(e) = loaded {
        // It is of no use half full.
        let _ = drop_copy(state, &id).await;
        return Err(e);
    }
    Ok(id)
}

/// The migrations of a copy go to the project, and the copy is deleted. Answers what it was a copy of.
#[tauri::command]
pub async fn mysql_keep(id: String, state: Open<'_>) -> Result<String> {
    let _alone = Alone::on(&id)?;
    let db = place::db(&state, &id).await?;
    let Some(copy) = db.saved.copy.clone() else { return Err("This is not a copy.".into()) };
    if db.saved.loose {
        return Err("What it was copied from has no migrations. Change that one in the same way.".into());
    }
    blocking(move || migrations::hand_over(&db)).await?;
    drop_copy(&state, &id).await?;
    Ok(copy.of)
}

#[tauri::command]
pub async fn mysql_backups(id: String, state: Open<'_>) -> Result<Vec<dump::Backup>> {
    dump::list(&place::db(&state, &id).await?.chosen()?).await
}

#[tauri::command]
pub async fn mysql_snapshot(id: String, general: General, state: Open<'_>) -> Result<String> {
    let _alone = Alone::on(&id)?;
    dump::keep(&place::db(&state, &id).await?.chosen()?, "By hand", false, general).await
}

/// Puts a database back as a backup has it.
#[tauri::command]
pub async fn mysql_return(id: String, name: String, general: General, state: Open<'_>) -> Result<()> {
    let _alone = Alone::on(&id)?;
    let db = place::db(&state, &id).await?.writable()?;
    dump::restore(&db, &dump::found(&db, &name)?, "Before a restore", true, general).await?;
    place::change(&id, |s| (s.undo, s.error) = (None, None))
}

#[tauri::command]
pub async fn mysql_drop(id: String, name: String, state: Open<'_>) -> Result<()> {
    let db = place::db(&state, &id).await?;
    let file = dump::found(&db, &name)?;
    fs::remove_file(file).map_err(err)?;
    if db.saved.undo.is_some_and(|u| u.backup == name) {
        place::change(&id, |s| s.undo = None)?;
    }
    Ok(())
}

/// All of it as one file, or back from one.
#[tauri::command]
pub async fn mysql_file(id: String, path: String, restore: bool, general: General, state: Open<'_>) -> Result<()> {
    let _alone = Alone::on(&id)?;
    let db = place::db(&state, &id).await?.chosen()?;
    if !restore {
        return dump::write_file(&db, Path::new(&path), None).await.map(drop);
    }
    dump::restore(&db.writable()?, Path::new(&path), "Before an import", false, general).await?;
    place::change(&id, |s| s.undo = None)
}

/// `keep` moves the passwords of its connection.
#[tauri::command]
pub async fn mysql_set(id: String, options: Options, keep: Option<Keep>) -> Result<()> {
    blocking(move || {
        let (root, connection) = store::owner(place::connection_of(&id))?;
        let start = place::saved_of(&id, &connection)?;
        place::change(&id, |s| *s = Saved { options, ..start })?;
        match keep {
            Some(keep) if keep != connection.keep => match store::put(&root, Connection { keep, ..connection }, [(Secret::Database, None), (Secret::Ssh, None)])? {
                Some(e) => Err(e),
                None => Ok(()),
            },
            _ => Ok(()),
        }
    })
    .await
}

/// How many `.sql` files a folder of the project has. `None` when nothing is there.
#[tauri::command]
pub async fn mysql_there(root: String, path: String) -> Result<Option<usize>> {
    blocking(move || Ok((place::inside(&path) && Path::new(&root).join(&path).exists()).then(|| migrations::count(&root, &path)))).await
}

/// Moves the project's files. The card then writes the paths to `brisa.json`.
#[tauri::command]
pub async fn mysql_paths(root: String, paths: Paths) -> Result<()> {
    blocking(move || place::move_files(&root, &place::paths(&root), &paths)).await
}

/// Deletes all tables, after a backup.
#[tauri::command]
pub async fn mysql_clear(id: String, general: General, state: Open<'_>) -> Result<()> {
    let _alone = Alone::on(&id)?;
    let db = place::db(&state, &id).await?.writable()?;
    if db.saved.copy.is_none() {
        dump::keep(&db, "Before Clear Database", true, general).await?;
    }
    dump::empty(&mut db.writer().await?, &db.database).await?;
    place::change(&id, |s| (s.undo, s.error) = (None, None))
}

/// Deletes the database itself, after a backup.
#[tauri::command]
pub async fn mysql_drop_database(id: String, general: General, state: Open<'_>) -> Result<()> {
    {
        let _alone = Alone::on(&id)?;
        let db = place::db(&state, &id).await?.writable()?;
        if db.saved.copy.is_some() {
            return drop_copy(&state, &id).await;
        }
        dump::keep(&db, "Before it was deleted", true, general).await?;
        db.writer().await?.query_drop(format!("DROP DATABASE {}", name(&db.database))).await?;
        // Its connection stays, for the others of its server.
        if !id.contains(':') {
            return place::change(&id, |s| (s.ready, s.database, s.undo, s.error) = (false, String::new(), None, None));
        }
    }
    place::drop_saved(&id)
}

#[tauri::command]
pub async fn mysql_server(id: String, state: Open<'_>) -> Result<server::Server> {
    let db = place::db(&state, &id).await?;
    let my = db.my();
    super::with!(my.browse, |conn| server::read(conn, &db))
}

/// Stops a query of anyone, as far as the server lets this user.
#[tauri::command]
pub async fn mysql_stop(id: String, query: u64, state: Open<'_>) -> Result<()> {
    let db = place::db(&state, &id).await?;
    server::stop(&mut db.reader().await?, query).await
}

#[tauri::command]
pub async fn mysql_test(id: String, state: Open<'_>) -> Result<Vec<server::Problem>> {
    server::test(&place::db(&state, &id).await?.chosen()?).await
}

#[tauri::command]
pub async fn mysql_fill(id: String, table: String, rows: Vec<Cells>, state: Open<'_>) -> Result<usize> {
    rows::fill(&place::db(&state, &id).await?.writable()?, &table, rows).await
}
