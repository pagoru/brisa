//! Opening SQLite files so that looking changes nothing and SQL of a project stays in its own file, and whole copies of
//! them while other programs write.

use crate::db::{Failure, Result};
use rusqlite::{
    Connection, ErrorCode, OpenFlags,
    backup::Backup,
    config::DbConfig,
    hooks::{AuthAction, AuthContext, Authorization},
    types::ValueRef,
};
use std::{
    collections::HashMap,
    fs,
    hash::{DefaultHasher, Hash, Hasher},
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::{
        Arc, LazyLock, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

pub const HEAD: &[u8; 16] = b"SQLite format 3\0";
/// Files that SQLite keeps beside a database.
const PARTS: [&str; 4] = ["", "-wal", "-shm", "-journal"];

pub fn err(e: impl std::fmt::Display) -> Failure {
    e.to_string().into()
}

/// What SQLite says, in the words of the card.
pub fn told(e: rusqlite::Error) -> Failure {
    match e.sqlite_error_code() {
        Some(ErrorCode::OperationInterrupted) => Failure::Cancelled,
        Some(ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked) => "Another program is writing to this database. Try again, or make Brisa wait longer in its Settings.".into(),
        Some(ErrorCode::NotADatabase) => "This is not an SQLite database, or it is encrypted.".into(),
        _ => err(e),
    }
}

/// How a database is used here.
#[derive(Clone, Copy)]
pub struct How {
    /// Milliseconds to wait while another program writes.
    pub wait: u64,
    pub foreign_keys: bool,
}

pub fn part(path: &Path, end: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(end);
    name.into()
}

fn head(path: &Path) -> Option<[u8; 100]> {
    let mut bytes = [0; 100];
    read_start(path, &mut bytes).ok()?;
    bytes.starts_with(HEAD).then_some(bytes)
}

/// Closing a file drops every lock that this process has on it, those of SQLite included, and another program could
/// then write in the middle of a change. So a database that was read here stays open for as long as it exists.
#[cfg(unix)]
fn read_start(path: &Path, bytes: &mut [u8]) -> std::io::Result<()> {
    use std::os::unix::fs::{FileExt, MetadataExt};
    static OPEN: LazyLock<Mutex<HashMap<(u64, u64), fs::File>>> = LazyLock::new(Mutex::default);
    let of = |m: fs::Metadata| (m.dev(), m.ino());
    let mut open = OPEN.lock().unwrap();
    open.retain(|_, file| file.metadata().is_ok_and(|m| m.nlink() > 0));
    let id = of(fs::metadata(path)?);
    if let Some(file) = open.get(&id) {
        return file.read_exact_at(bytes, 0);
    }
    let file = fs::File::open(path)?;
    let id = of(file.metadata()?);
    let read = file.read_exact_at(bytes, 0);
    if read.is_ok() && bytes.starts_with(HEAD) {
        // One that took its place just now may be known already: then this handle must not close either.
        if let Some(old) = open.insert(id, file) {
            std::mem::forget(old);
        }
    }
    read
}

#[cfg(not(unix))]
fn read_start(path: &Path, bytes: &mut [u8]) -> std::io::Result<()> {
    use std::io::Read;
    fs::File::open(path)?.read_exact(bytes)
}

fn ready(db: &Connection, how: How) -> rusqlite::Result<()> {
    db.busy_timeout(Duration::from_millis(how.wait))?;
    // A file from elsewhere may have a schema that was made to do harm.
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_DEFENSIVE, true)?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_TRUSTED_SCHEMA, false)?;
    db.pragma_update(None, "foreign_keys", how.foreign_keys)
}

/// To look only. One in WAL mode is not opened as read only, as that would leave its two files behind.
pub fn look(path: &Path, how: How) -> Result<Connection> {
    let open = |flag| -> rusqlite::Result<Connection> {
        let db = Connection::open_with_flags(path, flag | OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
        ready(&db, how)?;
        db.pragma_update(None, "query_only", true)?;
        // It opens with the first read.
        db.query_row("SELECT count(*) FROM sqlite_schema", [], |_| Ok(()))?;
        Ok(db)
    };
    if !path.is_file() {
        return Err(format!("{} is not there any more.", path.display()).into());
    }
    let wal = head(path).is_some_and(|h| h[18] == 2);
    if wal {
        return open(OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(told);
    }
    // One that was left in the middle of a change has to be put right first, which takes writing.
    open(OpenFlags::SQLITE_OPEN_READ_ONLY).or_else(|_| open(OpenFlags::SQLITE_OPEN_READ_WRITE)).map_err(told)
}

pub fn change(path: &Path, how: How) -> Result<Connection> {
    if !path.is_file() {
        return Err(format!("{} is not there any more.", path.display()).into());
    }
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX).map_err(told)?;
    ready(&db, how).map_err(told)?;
    Ok(db)
}

pub fn create(path: &Path, how: How) -> Result<Connection> {
    fs::create_dir_all(path.parent().unwrap_or(Path::new("."))).map_err(err)?;
    let db = Connection::open(path).map_err(told)?;
    ready(&db, how).map_err(told)?;
    journal(&db, "wal")?;
    Ok(db)
}

pub fn memory() -> Result<Connection> {
    let db = Connection::open_in_memory().map_err(told)?;
    ready(&db, How { wait: 0, foreign_keys: false }).map_err(told)?;
    Ok(db)
}

pub fn journal(db: &Connection, mode: &str) -> Result<()> {
    let mode = if mode == "wal" { "wal" } else { "delete" };
    let now: String = db.query_row(&format!("PRAGMA journal_mode = {mode}"), [], |r| r.get(0)).map_err(told)?;
    if now != mode {
        return Err("Another program has this database open. Close it to change its journal.".into());
    }
    Ok(())
}

pub fn journal_of(path: &Path) -> &'static str {
    if head(path).is_some_and(|h| h[18] == 2) { "wal" } else { "delete" }
}

/// Runs a write as a whole or not at all.
pub fn whole<T>(db: &mut Connection, work: impl FnOnce(&mut Connection) -> Result<T>) -> Result<T> {
    db.execute_batch("BEGIN IMMEDIATE").map_err(told)?;
    let done = work(db).and_then(|answer| db.execute_batch("COMMIT").map(|()| answer).map_err(told));
    // Some errors have already ended it.
    if done.is_err() && !db.is_autocommit() {
        db.execute_batch("ROLLBACK").map_err(told)?;
    }
    done
}

/// SQL that Brisa did not write can use its own database, but neither other files nor the transaction that it runs in.
/// `more` hears of everything else first, and may refuse it too.
pub fn guarded<T>(db: &mut Connection, more: impl FnMut(&AuthContext) -> bool + Send + 'static, work: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> Result<T> {
    let refused: Arc<Mutex<Option<&str>>> = Arc::default();
    let (note, mut more) = (refused.clone(), more);
    let judge = move |c: AuthContext| {
        let no = match c.action {
            AuthAction::Attach { .. } | AuthAction::Detach { .. } => "SQL that opens other files, as ATTACH does, is not run here.",
            AuthAction::Transaction { .. } => "Brisa runs all of this in one transaction, so it cannot begin or end its own.",
            AuthAction::Function { function_name } if function_name.eq_ignore_ascii_case("load_extension") => "Extensions are not loaded here.",
            AuthAction::Pragma { pragma_name, pragma_value: Some(_) } if pragma_name.eq_ignore_ascii_case("writable_schema") => "The list of tables is not written by hand here.",
            _ if more(&c) => return Authorization::Allow,
            _ => "",
        };
        note.lock().unwrap().get_or_insert(no);
        Authorization::Deny
    };
    db.authorizer(Some(judge)).map_err(told)?;
    let answer = work(db);
    db.authorizer(None::<fn(AuthContext) -> Authorization>).map_err(told)?;
    let why = refused.lock().unwrap().take().filter(|why| !why.is_empty());
    answer.map_err(|e| why.map_or_else(|| told(e), Into::into))
}

/// Gives up after a while. Tells whether it did.
pub fn within<T>(db: &mut Connection, limit: Duration, work: impl FnOnce(&mut Connection) -> Result<T>) -> Result<Option<T>> {
    let (end, late) = (Instant::now() + limit, Arc::new(AtomicBool::new(false)));
    let flag = late.clone();
    let judge = move || {
        let over = Instant::now() > end;
        flag.fetch_or(over, Ordering::Relaxed);
        over
    };
    db.progress_handler(10_000, Some(judge)).map_err(told)?;
    let answer = work(db);
    db.progress_handler(0, None::<fn() -> bool>).map_err(told)?;
    if late.load(Ordering::Relaxed) { Ok(None) } else { answer.map(Some) }
}

pub fn one<T: rusqlite::types::FromSql>(db: &Connection, sql: &str) -> Result<T> {
    db.query_row(sql, [], |r| r.get(0)).map_err(told)
}

pub fn has(db: &Connection, table: &str) -> Result<bool> {
    db.query_row("SELECT count(*) FROM sqlite_schema WHERE name = ?1", [table], |r| r.get::<_, i64>(0)).map(|n| n > 0).map_err(told)
}

/// Whether a file is an SQLite database, and not one of Deno KV, which has a panel of its own.
pub fn is_sqlite(path: &Path) -> bool {
    if head(path).is_none() {
        return false;
    }
    let kv = || -> Result<bool> {
        let db = look(path, How { wait: 500, foreign_keys: false })?;
        Ok(has(&db, "kv")? && has(&db, "data_version")?)
    };
    !kv().unwrap_or(false)
}

/// Another one after each change, whoever makes it.
pub fn version(path: &Path) -> String {
    let of = |path: PathBuf| match fs::metadata(path) {
        Ok(m) => format!("{:?} {}", m.modified().ok(), m.len()),
        Err(_) => String::new(),
    };
    // An empty one counts as none: it comes and goes as others open the database.
    let wal = part(path, "-wal");
    let wal = if fs::metadata(&wal).is_ok_and(|m| m.len() > 0) { of(wal) } else { String::new() };
    format!("{} {wal}", of(path.to_owned()))
}

fn over(from: &Connection, to: &mut Connection) -> Result<()> {
    let copy = Backup::new(from, to).map_err(told)?;
    copy.run_to_completion(1000, Duration::from_millis(1), None).map_err(told)
}

/// Copies a database that may be open and changing, to a file that is not there yet.
pub fn snapshot(from: &Path, to: &Path, how: How) -> Result<()> {
    fs::create_dir_all(to.parent().unwrap_or(Path::new("."))).map_err(err)?;
    let source = look(from, how)?;
    let mut target = Connection::open(to).map_err(told)?;
    let done = over(&source, &mut target).and_then(|()| journal(&target, "delete"));
    drop(target);
    if done.is_err() {
        let _ = remove(to);
    }
    done
}

/// Makes a database what a copy is, in one step, also for a program that has it open.
pub fn replace(path: &Path, by: &Path, how: How) -> Result<()> {
    let mode = journal_of(path);
    let source = look(by, how)?;
    let mut target = change(path, how)?;
    over(&source, &mut target)?;
    // The copy does not have the journal of the database. While another program has it open it stays as it is.
    let _ = journal(&target, mode);
    Ok(())
}

pub fn remove(path: &Path) -> Result<()> {
    for end in PARTS {
        match fs::remove_file(part(path, end)) {
            Err(e) if e.kind() != ErrorKind::NotFound => return Err(err(e)),
            _ => {}
        }
    }
    Ok(())
}

pub fn rename(from: &Path, to: &Path, how: How) -> Result<()> {
    fs::create_dir_all(to.parent().unwrap_or(Path::new("."))).map_err(err)?;
    // What is still in the WAL goes into the file.
    let db = change(from, how)?;
    db.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(())).map_err(told)?;
    drop(db);
    for end in PARTS {
        match fs::rename(part(from, end), part(to, end)) {
            Err(e) if e.kind() != ErrorKind::NotFound || end.is_empty() => return Err(err(e)),
            _ => {}
        }
    }
    Ok(())
}

pub fn q(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// The tables with rows of the user, without those that SQLite or a module keeps for itself.
pub fn tables(db: &Connection) -> Result<Vec<String>> {
    let mut found = db
        .prepare("SELECT l.name FROM pragma_table_list l JOIN sqlite_schema s ON s.name = l.name AND s.type = 'table' WHERE l.schema = 'main' AND l.type IN ('table', 'virtual') AND l.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND l.name <> 'migrations' ORDER BY s.rowid")
        .map_err(told)?;
    found.query_map([], |r| r.get(0)).map_err(told)?.collect::<rusqlite::Result<_>>().map_err(told)
}

pub fn count(db: &Connection) -> Result<i64> {
    tables(db)?.iter().map(|t| Ok(one::<i64>(db, &format!("SELECT count(*) FROM {}", q(t))).unwrap_or(0))).sum()
}

/// The rows of a table by a number for their key, each with one for all that it holds.
fn marks(db: &Connection, table: &str, columns: &[String]) -> Result<HashMap<u64, u64>> {
    if columns.is_empty() {
        return Ok(HashMap::new());
    }
    let mut keys = Vec::new();
    let mut info = db.prepare(&format!("SELECT name FROM pragma_table_info({}) WHERE pk > 0 ORDER BY pk", q(table))).map_err(told)?;
    for name in info.query_map([], |r| r.get::<_, String>(0)).map_err(told)? {
        keys.push(q(&name.map_err(told)?));
    }
    if keys.is_empty() {
        keys.push("rowid".into());
    }
    let own = keys.len();
    let list = keys.into_iter().chain(columns.iter().map(|c| q(c))).collect::<Vec<_>>().join(", ");
    let mut read = db.prepare(&format!("SELECT {list} FROM {}", q(table))).map_err(told)?;
    let (width, mut rows, mut all) = (read.column_count(), read.query([]).map_err(told)?, HashMap::new());
    while let Some(row) = rows.next().map_err(told)? {
        let mark = |from: usize, to: usize| -> rusqlite::Result<u64> {
            let mut hash = DefaultHasher::new();
            for i in from..to {
                match row.get_ref(i)? {
                    ValueRef::Null => 0.hash(&mut hash),
                    ValueRef::Integer(n) => (1, n).hash(&mut hash),
                    ValueRef::Real(n) => (2, n.to_bits()).hash(&mut hash),
                    ValueRef::Text(t) => (3, t).hash(&mut hash),
                    ValueRef::Blob(b) => (4, b).hash(&mut hash),
                }
            }
            Ok(hash.finish())
        };
        all.insert(mark(0, own).map_err(told)?, mark(own, width).map_err(told)?);
    }
    Ok(all)
}

/// Too much to read twice only to say how much changed.
const BIG: u64 = 200_000_000;

/// How many rows are only in one of two databases, or not the same. Of tables that changed, the columns that both have
/// count. `None` for a big one.
pub fn changed_rows(path: &Path, other: &Path, how: How) -> Result<Option<usize>> {
    if fs::metadata(path).map_err(err)?.len() > BIG {
        return Ok(None);
    }
    let (mine, theirs) = (look(path, how)?, look(other, how)?);
    let (a, b) = (tables(&mine)?, tables(&theirs)?);
    let columns = |db: &Connection, table: &str| -> Result<Vec<String>> {
        let mut info = db.prepare(&format!("SELECT name FROM pragma_table_info({})", q(table))).map_err(told)?;
        info.query_map([], |r| r.get(0)).map_err(told)?.collect::<rusqlite::Result<_>>().map_err(told)
    };
    let mut n = 0;
    for table in a.iter().chain(b.iter().filter(|t| !a.contains(t))) {
        let has = |db, all: &[String]| if all.contains(table) { columns(db, table) } else { Ok(Vec::new()) };
        let (x, y) = (has(&mine, &a)?, has(&theirs, &b)?);
        let both: Vec<_> = if x.is_empty() || y.is_empty() { Vec::new() } else { x.iter().filter(|c| y.contains(c)).cloned().collect() };
        let of = |own: Vec<String>| if both.is_empty() { own } else { both.clone() };
        // A table that cannot be read, as one of a module that is not here, has nothing to compare.
        let (old, new) = (marks(&theirs, table, &of(y)).unwrap_or_default(), marks(&mine, table, &of(x)).unwrap_or_default());
        n += new.iter().filter(|(k, v)| old.get(k) != Some(v)).count() + old.keys().filter(|k| !new.contains_key(k)).count();
    }
    Ok(Some(n))
}
