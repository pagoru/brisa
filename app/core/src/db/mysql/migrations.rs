//! The migrations of a project on one database. MySQL keeps each statement as soon as it ran, so what is written down is
//! how many of a migration ran, and one that stopped goes on from there. The app does the same (`app.ts.txt`).

use super::super::{Failure, Result, blocking};
use super::{Conn, dump, lost, name, place::{self, Db, General, Places, RAN, Undo, err}, sql, tables};
use mysql_async::{Row, prelude::Queryable};
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
    time::Instant,
};

#[derive(Debug, Serialize)]
pub struct Migration {
    pub name: String,
    pub file: String,
    /// In milliseconds, once all of it ran here.
    pub at: Option<u64>,
    pub took: Option<u64>,
}

/// It ran here, and the project does not have it.
#[derive(Debug, Serialize)]
pub struct Elsewhere {
    name: String,
    at: u64,
    took: Option<u64>,
}

#[derive(Debug, Serialize)]
pub struct Stopped {
    name: String,
    /// The statement that did not run, from 1.
    at: usize,
    of: usize,
    sql: String,
    error: String,
}

#[derive(Debug, Default, Serialize)]
pub struct State {
    pub migrations: Vec<Migration>,
    pub elsewhere: Vec<Elsewhere>,
    pub stopped: Option<Stopped>,
}

#[derive(Debug)]
struct Ran {
    name: String,
    step: usize,
    done: bool,
    at: u64,
    took: Option<u64>,
}

/// The `.sql` files of a folder, by name, without the ending.
fn files(folder: &Path) -> Vec<(String, PathBuf)> {
    let all = fs::read_dir(folder).into_iter().flatten().flatten().map(|e| e.path());
    let mut all: Vec<_> = all.filter_map(|p| Some((p.file_name()?.to_str()?.strip_suffix(".sql")?.to_owned(), p))).filter(|(n, _)| !n.starts_with('.')).collect();
    all.sort();
    all
}

/// Those of the project, and those that a copy made for itself.
pub fn all(db: &Db) -> Result<Vec<(String, PathBuf)>> {
    if db.saved.loose {
        return Ok(Vec::new());
    }
    let mut all = files(&Path::new(&db.root).join(db.paths().migrations));
    if let Some(own) = db.ahead()? {
        all.extend(files(&own));
        all.sort();
        all.dedup_by(|a, b| a.0 == b.0);
    }
    Ok(all)
}

pub fn count(root: &str, folder: &str) -> usize {
    files(&Path::new(root).join(folder)).len()
}

/// The statements of a migration, as the app splits them too.
fn statements(text: &str) -> Vec<String> {
    sql::statements(text).into_iter().map(|s| text[s.range].to_owned()).collect()
}

async fn ran(conn: &mut Conn, database: &str) -> Result<Vec<Ran>> {
    let found = conn.query::<Row, _>(format!("SELECT name, step, done, UNIX_TIMESTAMP(at), took FROM {}.{RAN} ORDER BY name", name(database))).await;
    let rows = match found {
        Ok(rows) => rows,
        // ER_NO_SUCH_TABLE
        Err(mysql_async::Error::Server(e)) if e.code == 1146 => return Ok(Vec::new()),
        Err(e) => return Err(e.into()),
    };
    let one = |r: Row| Ran {
        name: r.get(0).unwrap_or_default(),
        step: r.get(1).unwrap_or_default(),
        done: r.get::<u8, _>(2).unwrap_or_default() == 1,
        at: r.get::<Option<f64>, _>(3).flatten().unwrap_or_default() as u64 * 1000,
        took: r.get::<Option<u64>, _>(4).flatten(),
    };
    Ok(rows.into_iter().map(one).collect())
}

pub async fn state(conn: &mut Conn, db: &Db) -> Result<State> {
    if db.saved.loose {
        return Ok(State::default());
    }
    let (files, ran) = (all(db)?, ran(conn, &db.database).await?);
    let half = ran.iter().find(|r| !r.done && files.iter().any(|(n, _)| *n == r.name));
    let stopped = half.and_then(|r| {
        let text = fs::read_to_string(&files.iter().find(|(n, _)| *n == r.name)?.1).ok()?;
        let parts = statements(&text);
        let known = db.saved.error.as_ref().filter(|(n, _)| *n == r.name).map(|(_, why)| why.clone());
        Some(Stopped {
            name: r.name.clone(),
            at: r.step + 1,
            of: parts.len(),
            sql: parts.get(r.step).cloned().unwrap_or_default(),
            error: known.unwrap_or_else(|| "It stopped here.".into()),
        })
    });
    let done = |n: &str| ran.iter().find(|r| r.done && r.name == n);
    Ok(State {
        elsewhere: ran.iter().filter(|r| r.done && !files.iter().any(|(n, _)| *n == r.name)).map(|r| Elsewhere { name: r.name.clone(), at: r.at, took: r.took }).collect(),
        migrations: files.into_iter().map(|(name, file)| Migration { at: done(&name).map(|r| r.at), took: done(&name).and_then(|r| r.took), file: file.to_string_lossy().into_owned(), name }).collect(),
        stopped,
    })
}

const TABLE: &str = "(name VARCHAR(200) NOT NULL PRIMARY KEY, step INT NOT NULL, done BOOLEAN NOT NULL DEFAULT FALSE, \
                     at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, took INT)";

async fn prepare(conn: &mut Conn) -> Result<()> {
    Ok(conn.query_drop(format!("CREATE TABLE IF NOT EXISTS {RAN} {TABLE}")).await?)
}

/// Writes down that all of a migration ran, or was there already.
async fn finish(conn: &mut Conn, migration: &str, steps: usize, took: u64) -> Result<()> {
    let text = format!(
        "INSERT INTO {RAN} (name, step, done, took) VALUES (?, ?, TRUE, ?) ON DUPLICATE KEY UPDATE step = VALUES(step), done = TRUE, at = CURRENT_TIMESTAMP, took = VALUES(took)"
    );
    Ok(conn.exec_drop(text, (migration, steps, took)).await?)
}

/// A statement that stopped: how many ran before it, and why.
struct Halt {
    step: usize,
    of: usize,
    why: Failure,
}

/// The rest of a migration. With `written`, each step is written down.
async fn run(conn: &mut Conn, migration: &str, parts: &[String], from: usize, written: bool) -> std::result::Result<u64, Halt> {
    let start = Instant::now();
    let mut stop = None;
    for (i, part) in parts.iter().enumerate().skip(from) {
        if let Err(e) = conn.query_drop(part.as_str()).await {
            stop = Some((i, Failure::from(e)));
            break;
        }
        if written {
            let note = format!("INSERT INTO {RAN} (name, step) VALUES (?, ?) ON DUPLICATE KEY UPDATE step = VALUES(step)");
            if let Err(e) = conn.exec_drop(note, (migration, i + 1)).await {
                stop = Some((i + 1, lost(&format!("{e}. Statement {} ran, but this could not be written down in {RAN}.", i + 1))));
                break;
            }
        }
    }
    if let Some((step, why)) = stop {
        return Err(Halt { step, of: parts.len(), why });
    }
    let took = start.elapsed().as_millis() as u64;
    if written && let Err(why) = finish(conn, migration, parts.len(), took).await {
        return Err(Halt { step: parts.len(), of: parts.len(), why });
    }
    Ok(took)
}

pub fn said(e: Failure) -> String {
    match e {
        Failure::Message { message } => explain(&message),
        Failure::Lost { message } => format!("The connection was lost: {message}"),
        Failure::Cancelled => "It was stopped.".into(),
        Failure::Writes => "The server is read only.".into(),
        _ => "The server did not let it run.".into(),
    }
}

fn explain(message: &str) -> String {
    if message.contains("(1205)") {
        return "Something else has the table open for too long, as Server shows. Try again, or wait longer: its Settings say how long.".into();
    }
    message.into()
}

/// A connection that gives up when a table is used by others, and the lock that the app takes too.
async fn changer(db: &Db) -> Result<Conn> {
    let mut conn = db.writer().await?;
    let wait = db.saved.options.wait.clamp(1, 600);
    conn.query_drop(format!("SET SESSION lock_wait_timeout = {wait}, SESSION innodb_lock_wait_timeout = {wait}")).await?;
    let mine: Option<Option<u8>> = conn.query_first("SELECT GET_LOCK(SHA1(CONCAT(DATABASE(), '.migrations')), 1)").await?;
    if mine.flatten() != Some(1) {
        return Err("The app, or another Brisa, is running migrations now. Try again in a moment.".into());
    }
    Ok(conn)
}

/// Those that are missing, up to one of them or all. Answers how long they took and whether a backup was made.
pub async fn migrate(db: &Db, up_to: Option<&str>, general: General) -> Result<(u64, bool)> {
    let mut conn = changer(db).await?;
    let ran = ran(&mut conn, &db.database).await?;
    let missing: Vec<_> = all(db)?.into_iter().filter(|(n, _)| up_to.is_none_or(|to| n.as_str() <= to) && !ran.iter().any(|r| r.done && r.name == *n)).collect();
    let resumes = ran.iter().any(|r| !r.done && missing.iter().any(|(n, _)| *n == r.name));
    // What is half done was backed up before it started.
    let backup = !resumes && !missing.is_empty() && dump::before(db, "Before a migration", general).await?.is_some();
    prepare(&mut conn).await?;
    let mut took = 0;
    for (migration, file) in missing {
        let parts = statements(&fs::read_to_string(&file).map_err(|e| format!("{}: {e}", file.display()))?);
        let from = ran.iter().find(|r| r.name == migration).map_or(0, |r| r.step);
        match run(&mut conn, &migration, &parts, from, true).await {
            Ok(ms) => took += ms,
            Err(halt) => {
                let why = said(halt.why);
                place::change(&db.id, |s| s.error = Some((migration.clone(), why.clone())))?;
                let kept = if halt.step == 0 { "Nothing of it ran".to_owned() } else { format!("{} of its {} statements ran and stay", halt.step, halt.of) };
                return Err(format!("{migration} stopped: {why} {kept}.").into());
            }
        }
    }
    place::change(&db.id, |s| (s.error, s.undo) = (None, None))?;
    let _ = conn.disconnect().await;
    Ok((took, backup))
}

/// Without how it wants to be done, for a server that cannot do it that way.
fn any_way(statement: &str) -> Option<String> {
    let kept: Vec<&str> = statement.lines().filter(|l| !l.trim_start().starts_with("ALGORITHM = ") && !l.trim_start().starts_with("LOCK = ")).collect();
    let text = kept.join("\n");
    (text.len() < statement.len()).then(|| text.trim_end().trim_end_matches(',').to_owned())
}

/// Runs the statements on an empty database with the same tables, and answers them as this server takes them. `None`
/// when this user may not make one.
async fn try_out(db: &Db, parts: &[String]) -> Result<Option<Vec<String>>> {
    let mut conn = db.writer().await?;
    let made = tables::schema(&mut conn, &db.database).await?;
    let base: String = db.database.chars().take(40).collect();
    let place = format!("{base}_brisa_try_{}", dump::now() % 1_000_000_000);
    let collation: Option<String> = conn.exec_first("SELECT DEFAULT_COLLATION_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?", (&db.database,)).await?;
    let collate = collation.filter(|c| c.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')).map(|c| format!(" COLLATE {c}")).unwrap_or_default();
    match conn.query_drop(format!("CREATE DATABASE {}{collate}", name(&place))).await {
        Ok(()) => {}
        Err(mysql_async::Error::Server(e)) if matches!(e.code, 1044 | 1045 | 1227) => return Ok(None),
        Err(e) => return Err(e.into()),
    }
    let work = async {
        conn.query_drop(format!("USE {}", name(&place))).await?;
        for one in &made {
            // A view, a routine or a trigger may need what this user may not make. The tables are what counts.
            if let Err(e) = conn.query_drop(one).await && one.starts_with("CREATE TABLE") {
                return Err(e.into());
            }
        }
        let mut out = Vec::new();
        for part in parts {
            match conn.query_drop(part).await {
                Ok(()) => out.push(part.clone()),
                // ER_ALTER_OPERATION_NOT_SUPPORTED, with its reason, and ER_UNKNOWN_ALTER_ALGORITHM.
                Err(mysql_async::Error::Server(e)) if matches!(e.code, 1845 | 1846 | 1800) && any_way(part).is_some() => {
                    let plain = any_way(part).unwrap_or_default();
                    conn.query_drop(&plain).await?;
                    out.push(plain);
                }
                Err(e) => return Err(Failure::from(format!("{}, in: {}", said(e.into()), part.lines().next().unwrap_or_default()))),
            }
        }
        Ok(out)
    };
    let done = work.await;
    // With a connection of its own, as this one may be lost.
    if conn.query_drop(format!("DROP DATABASE IF EXISTS {}", name(&place))).await.is_err() {
        db.writer().await?.query_drop(format!("DROP DATABASE IF EXISTS {}", name(&place))).await?;
    }
    done.map(Some)
}

#[derive(Debug, Serialize)]
pub struct Applied {
    pub took: u64,
    /// Why it stopped halfway.
    pub stopped: Option<String>,
    /// The migration that it wrote.
    pub file: Option<String>,
}

pub struct Wanted<'a> {
    pub name: &'a str,
    pub code: &'a str,
    pub places: Places,
}

/// Changes the tables: tried on an empty copy, backed up, written as a migration and then run.
pub async fn apply(db: &Db, wanted: Wanted<'_>, general: General) -> Result<Applied> {
    let Wanted { name: migration, code, places } = wanted;
    let parts = statements(code);
    if parts.is_empty() {
        return Err("There is nothing to change.".into());
    }
    if migration.is_empty() || !migration.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("This is not a name for a migration.".into());
    }
    let mut conn = changer(db).await?;
    if state(&mut conn, db).await?.migrations.iter().any(|m| m.at.is_none()) {
        return Err("Run what is pending first, so the tables and the rows match.".into());
    }
    let tried = try_out(db, &parts).await?;
    let same = tried.as_ref().is_none_or(|t| *t == parts);
    let parts = tried.unwrap_or(parts);
    let text = if same { code.to_owned() } else { parts.iter().map(|p| format!("{p};\n")).collect::<Vec<_>>().join("\n") };
    let label = migration.splitn(3, "--").last().unwrap_or(migration);
    let backup = dump::before(db, &format!("Before {label}"), general).await?;
    let file = if db.saved.loose {
        None
    } else {
        let folder = db.ahead()?.unwrap_or_else(|| Path::new(&db.root).join(db.paths().migrations));
        fs::create_dir_all(&folder).map_err(err)?;
        if db.saved.copy.is_none() {
            place::write_app(&db.root, &db.paths())?;
        }
        let file = folder.join(format!("{migration}.sql"));
        if file.exists() {
            return Err(format!("There is a migration {migration} already.").into());
        }
        fs::write(&file, &text).map_err(err)?;
        prepare(&mut conn).await?;
        Some(file)
    };
    let done = run(&mut conn, migration, &parts, 0, file.is_some()).await;
    let shown = file.as_ref().map(|f| f.to_string_lossy().into_owned());
    let undo = backup.map(|backup| Undo { backup, file: shown.clone().unwrap_or_default(), text });
    let (took, stopped) = match done {
        Ok(took) => (took, None),
        Err(Halt { step: 0, why, .. }) if !matches!(why, Failure::Lost { .. }) => {
            if let Some(file) = &file {
                let _ = fs::remove_file(file);
            }
            return Err(said(why).into());
        }
        Err(halt) => {
            let why = said(halt.why);
            place::change(&db.id, |s| s.error = Some((migration.to_owned(), why.clone())))?;
            (0, Some(format!("{} of {} statements ran, and stay. The next one stopped: {why}", halt.step, halt.of)))
        }
    };
    place::change(&db.id, |s| {
        s.undo = undo;
        if stopped.is_none() {
            s.error = None;
        }
    })?;
    db.place(places)?;
    let _ = conn.disconnect().await;
    Ok(Applied { took, stopped, file: shown })
}

/// Puts back what the last change of the tables was made on, rows included. How it is now is backed up.
pub async fn undo(db: &Db, general: General) -> Result<()> {
    let Some(undo) = db.saved.undo.clone() else { return Ok(()) };
    let file = Path::new(&undo.file);
    if !undo.file.is_empty() && file.exists() && fs::read_to_string(file).ok().as_ref() != Some(&undo.text) {
        return Err("The migration was changed since. Restore the backup from Backups instead.".into());
    }
    dump::restore(db, &dump::found(db, &undo.backup)?, "Before Undo", true, general).await?;
    if !undo.file.is_empty() && file.exists() {
        fs::remove_file(file).map_err(err)?;
    }
    place::change(&db.id, |s| (s.undo, s.error) = (None, None))
}

/// The tables as they are now become the first migration, which counts as run.
pub async fn adopt(db: &Db, day: &str) -> Result<()> {
    if !db.root.is_empty() && count(&db.root, &db.paths().migrations) > 0 {
        return Err("The project has migrations already.".into());
    }
    let mut conn = db.writer().await?;
    let made = tables::schema(&mut conn, &db.database).await?;
    if made.is_empty() {
        return Err("This database has no tables yet.".into());
    }
    let paths = db.paths();
    let migration = format!("{day}--001--first");
    let file = Path::new(&db.root).join(&paths.migrations).join(format!("{migration}.sql"));
    let text = made.iter().map(|s| format!("{s};\n")).collect::<Vec<_>>().join("\n");
    prepare(&mut conn).await?;
    finish(&mut conn, &migration, statements(&text).len(), 0).await?;
    let _ = conn.disconnect().await;
    let (root, places) = (db.root.clone(), db.saved.places.clone());
    blocking(move || {
        place::write_app(&root, &paths)?;
        fs::write(file, text).map_err(err)?;
        if places.is_empty() { Ok(()) } else { place::draw(&root, &paths, places) }
    })
    .await
}

/// Gives the project the migrations that were made on a copy. They wait to run on its databases.
pub fn hand_over(db: &Db) -> Result<()> {
    let Some(own) = db.ahead()? else { return Ok(()) };
    let paths = db.paths();
    place::write_app(&db.root, &paths)?;
    let folder = Path::new(&db.root).join(&paths.migrations);
    let all = files(&own);
    if let Some((taken, _)) = all.iter().find(|(n, _)| folder.join(format!("{n}.sql")).exists()) {
        return Err(format!("The project has a migration {taken} already.").into());
    }
    for (migration, from) in all {
        fs::copy(&from, folder.join(format!("{migration}.sql"))).map_err(err)?;
        fs::remove_file(from).map_err(err)?;
    }
    place::draw(&db.root, &paths, db.places())
}

pub fn is_ahead(db: &Db) -> bool {
    db.ahead().ok().flatten().is_some_and(|f| !files(&f).is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_change_can_lose_how_it_wants_to_be_done() {
        assert_eq!(any_way("ALTER TABLE t\n  ADD COLUMN a INT,\n  ALGORITHM = INSTANT").as_deref(), Some("ALTER TABLE t\n  ADD COLUMN a INT"));
        assert_eq!(any_way("ALTER TABLE t\n  ADD KEY a (a),\n  ALGORITHM = INPLACE,\n  LOCK = NONE").as_deref(), Some("ALTER TABLE t\n  ADD KEY a (a)"));
        assert_eq!(any_way("UPDATE t SET a = 1"), None);
    }
}
