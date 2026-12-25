//! The databases of one project: which there are, and what the card asks of them.

use super::{
    backups,
    file::{self, How, count, err, guarded, is_sqlite, look, one, tables, told, whole, within},
    project::{Copy, Migration, Options, Paths, Places, Project, SomePaths, State, check_paths, diagram_text, folder_of, ignore, is_name, json, migrations_in, moved, read, write},
    rows::{self, Cells, Change, Page, Probe},
    schema,
};
use crate::db::{Failure, Result};
use rusqlite::{Connection, InterruptHandle};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex},
    time::{Duration, Instant, SystemTime},
};

/// What Settings > Databases says, for a database that has no wish of its own.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct General {
    pub before: bool,
    pub daily: bool,
    pub keep: usize,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "method", content = "args", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Ask {
    Databases,
    Find,
    Project,
    Tables,
    Rows { page: Page },
    Save { table: String, changes: Vec<Change> },
    Insert { table: String, cells: Cells },
    Fill { table: String, rows: Vec<Cells>, want: usize },
    TryDelete { table: String, key: String },
    Delete { table: String, key: String },
    Names { table: String },
    Probe { asked: Vec<Probe> },
    Run { text: String, values: BTreeMap<String, String>, write: bool },
    Stop,
    Test,
    Place { places: Places },
    Apply { name: String, code: String, places: Places },
    Migrate { up_to: Option<String> },
    Undo,
    Adopt { name: String, places: Places },
    Setup { paths: SomePaths },
    Ready { paths: SomePaths, options: Value, create: Option<String> },
    Choose { path: PathBuf },
    Forget,
    Default,
    Copy { backup: Option<String> },
    Keep,
    Backups,
    Snapshot,
    Return { name: String },
    Drop { name: String },
    Compact,
    Empty,
    Clear,
    RemoveFile,
    Move { to: String },
    Set { options: Value },
    Paths { paths: SomePaths },
    There { path: String },
    Version,
    Stamp,
}

impl Ask {
    /// It is alone with the database while it works.
    fn changes(&self) -> bool {
        !matches!(self, Ask::Databases | Ask::Find | Ask::Project | Ask::Tables | Ask::Rows { .. } | Ask::Names { .. } | Ask::Probe { .. } | Ask::Run { .. } | Ask::Stop | Ask::Test | Ask::Setup { .. } | Ask::Backups | Ask::There { .. } | Ask::Version | Ask::Stamp)
    }
}

/// One in the list.
struct Base {
    key: String,
    path: PathBuf,
    /// How the card names it.
    shown: String,
    copy: Option<Copy>,
    options: Options,
}

struct Undo {
    backup: String,
    /// What each file had before, and has since.
    files: Vec<(PathBuf, Option<String>, String)>,
}

type Locks = Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>;
static LOCKS: LazyLock<Locks> = LazyLock::new(Mutex::default);
static UNDO: LazyLock<Mutex<HashMap<PathBuf, Undo>>> = LazyLock::new(Mutex::default);
static RUNS: LazyLock<Mutex<HashMap<PathBuf, InterruptHandle>>> = LazyLock::new(Mutex::default);

/// The key of a database that the project has none of yet.
const NONE: &str = "none";

fn answer(value: impl serde::Serialize) -> Result<Value> {
    serde_json::to_value(value).map_err(err)
}

fn text(e: &Failure) -> String {
    match e {
        Failure::Message { message } => message.clone(),
        other => format!("{other:?}"),
    }
}

/// The migrations of a project, in an empty database. They may not take long, as they run only to draw the tables.
fn made(all: &[Migration]) -> Result<Connection> {
    let mut db = file::memory()?;
    within(&mut db, Duration::from_secs(5), |db| run_migrations(db, all, None))?.ok_or("The migrations take too long to draw their tables.")?;
    Ok(db)
}

/// Rows that refer to nothing, and views that read something that is gone.
fn broken(db: &Connection) -> Result<(usize, Option<(String, String)>, Vec<(String, String)>)> {
    let lost: Vec<(String, String)> = db.prepare("SELECT \"table\", parent FROM pragma_foreign_key_check").and_then(|mut s| s.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect()).map_err(told)?;
    let views: Vec<String> = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'view'").and_then(|mut s| s.query_map([], |r| r.get(0))?.collect()).map_err(told)?;
    let bad = views.into_iter().filter_map(|v| db.prepare(&format!("SELECT * FROM {} LIMIT 0", file::q(&v))).err().map(|e| (v, e.to_string()))).collect();
    Ok((lost.len(), lost.into_iter().next(), bad))
}

/// Fails when a change of the tables broke something that was well before.
fn still_whole(db: &Connection, lost: usize, views: &[(String, String)]) -> Result<()> {
    let (n, first, bad) = broken(db)?;
    if n > lost && let Some((table, parent)) = first {
        return Err(format!("{n} {} of {table} would refer to nothing in {parent}.", if n == 1 { "row" } else { "rows" }).into());
    }
    if let Some((view, why)) = bad.into_iter().find(|(v, _)| !views.iter().any(|(o, _)| o == v)) {
        return Err(format!("The view {view} reads something that is gone: {why}. Change or drop it first, with a query.").into());
    }
    Ok(())
}

/// Runs a change of the tables, all or none. References are checked at the end, as tables are made again on the way.
fn alter(db: &mut Connection, work: impl FnOnce(&mut Connection) -> Result<()>) -> Result<()> {
    db.pragma_update(None, "foreign_keys", false).map_err(told)?;
    whole(db, work)
}

/// As the file that the app imports does it, but all of them or none.
fn run_migrations(db: &mut Connection, all: &[Migration], up_to: Option<&str>) -> Result<()> {
    alter(db, |db| {
        db.execute_batch("CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").map_err(told)?;
        let ran: BTreeSet<_> = schema::ran(db)?.into_iter().map(|(name, _)| name).collect();
        for m in all.iter().filter(|m| !ran.contains(&m.name) && up_to.is_none_or(|last| m.name.as_str() <= last)) {
            let sql = m.text()?;
            guarded(db, |_| true, |db| db.execute_batch(&sql)).and_then(|()| still_whole(db, 0, &[])).map_err(|e| Failure::from(format!("{}: {}", m.name, text(&e))))?;
            db.execute("INSERT INTO migrations (name) VALUES (?1)", [&m.name]).map_err(told)?;
        }
        Ok(())
    })
}

pub fn milliseconds(at: SystemTime) -> i64 {
    at.duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(0))
}

pub struct Service {
    project: Project,
    general: General,
}

impl Service {
    pub fn new(root: &str, dir: PathBuf, general: General) -> Self {
        Self { project: Project { root: root.into(), dir }, general }
    }

    pub fn ask(&self, key: &str, ask: Ask) -> Result<Value> {
        let lock = ask.changes().then(|| LOCKS.lock().unwrap().entry(self.mark(key)).or_default().clone());
        let _alone = lock.as_ref().map(|l| l.lock().unwrap_or_else(std::sync::PoisonError::into_inner));
        match ask {
            Ask::Databases => self.databases(),
            Ask::Find => self.find(),
            Ask::Project => self.show(key),
            Ask::Tables => self.tables(key),
            Ask::Rows { page } => self.rows(key, &page),
            Ask::Save { table, changes } => self.writable(key).and_then(|b| rows::save(&b.path, b.how(), &table, &changes)).and_then(answer),
            Ask::Insert { table, cells } => self.writable(key).and_then(|b| rows::insert(&b.path, b.how(), &table, &cells)).and_then(answer),
            Ask::Fill { table, rows, want } => self.writable(key).and_then(|b| rows::insert_many(&b.path, b.how(), &table, &rows, want)).and_then(answer),
            Ask::TryDelete { table, key: row } => self.writable(key).and_then(|b| rows::delete(&b.path, b.how(), &table, &row, true)),
            Ask::Delete { table, key: row } => self.writable(key).and_then(|b| rows::delete(&b.path, b.how(), &table, &row, false)),
            Ask::Names { table } => rows::names(&self.open(key)?, &table),
            Ask::Probe { asked } => rows::probe(&self.open(key)?, &asked).and_then(answer),
            Ask::Run { text, values, write } => self.run(key, &text, &values, write),
            Ask::Stop => {
                if let Some(run) = RUNS.lock().unwrap().get(&self.mark(key)) {
                    run.interrupt();
                }
                Ok(Value::Null)
            }
            Ask::Test => self.test(key),
            Ask::Place { places } => self.place(key, places).and_then(answer),
            Ask::Apply { name, code, places } => self.apply(key, &name, &code, places),
            Ask::Migrate { up_to } => self.migrate(key, up_to.as_deref()),
            Ask::Undo => self.undo(key).and_then(answer),
            Ask::Adopt { name, places } => self.adopt(key, &name, &places).and_then(answer),
            Ask::Setup { paths } => self.setup(key, &paths),
            Ask::Ready { paths, options, create } => self.ready(key, &paths, options, create).and_then(answer),
            Ask::Choose { path } => self.choose(&path).and_then(answer),
            Ask::Forget => self.forget(key).and_then(answer),
            Ask::Default => self.project.set_main(&self.paths(), &self.file(key)?.key).and_then(answer),
            Ask::Copy { backup } => self.copy(key, backup.as_deref()).and_then(answer),
            Ask::Keep => self.keep(key).and_then(answer),
            Ask::Backups => backups::shown(&self.file(key)?.path, self.file(key)?.how()).and_then(answer),
            Ask::Snapshot => self.back_up(&self.file(key)?, "By hand", false).map(|_| Value::Null),
            Ask::Return { name } => self.back(key, &name).and_then(answer),
            Ask::Drop { name } => backups::drop(&self.file(key)?.path, &name).and_then(answer),
            Ask::Compact => self.compact(key),
            Ask::Empty => self.empty(key).and_then(answer),
            Ask::Clear => self.clear(key).and_then(answer),
            Ask::RemoveFile => self.remove_file(key).and_then(answer),
            Ask::Move { to } => self.rename(key, &to).and_then(answer),
            Ask::Set { options } => self.set(key, options).and_then(answer),
            Ask::Paths { paths } => self.set_paths(&paths).and_then(answer),
            Ask::There { path } => answer(self.project.at(&path).exists()),
            Ask::Version => self.base(key).map(|b| if b.path.exists() { file::version(&b.path).into() } else { Value::Null }),
            Ask::Stamp => self.stamp(key).and_then(answer),
        }
    }

    /// What tells a database apart from those of every project.
    fn mark(&self, key: &str) -> PathBuf {
        if key.starts_with("c:") { self.project.copy_folder(key) } else { self.project.at(key) }
    }

    fn paths(&self) -> Paths {
        self.project.paths(&self.project.scan())
    }

    fn base(&self, key: &str) -> Result<Base> {
        let state = self.project.state();
        let options = state.options.get(key).cloned().unwrap_or_default();
        let copy = state.copies.get(key).cloned();
        if key.starts_with("c:") {
            let copy = copy.ok_or("This copy was deleted.")?;
            let like = state.options.get(&copy.of).cloned().unwrap_or_default();
            let options = Options { foreign_keys: like.foreign_keys, wait: like.wait, ..Options::default() };
            return Ok(Base { key: key.into(), path: self.project.copy_folder(key).join("copy.db"), shown: copy.name.clone(), copy: Some(copy), options });
        }
        let shown = if key == NONE { "" } else { key };
        Ok(Base { key: key.into(), path: self.project.at(key), shown: shown.into(), copy: None, options })
    }

    /// One that is there.
    fn file(&self, key: &str) -> Result<Base> {
        if key == NONE || key.is_empty() {
            return Err("There is no database yet.".into());
        }
        let base = self.base(key)?;
        if base.path.is_file() { Ok(base) } else { Err(format!("{} is not there any more.", base.shown).into()) }
    }

    fn open(&self, key: &str) -> Result<Connection> {
        let b = self.file(key)?;
        look(&b.path, b.how())
    }

    fn may_change(&self, key: &str) -> Result<Base> {
        let b = self.file(key)?;
        if b.options.read_only { Err("This database is read only. Its Settings change that.".into()) } else { Ok(b) }
    }

    /// For its rows: they change once its tables are the ones of the project.
    fn writable(&self, key: &str) -> Result<Base> {
        let b = self.may_change(key)?;
        match self.fixed(&b, &look(&b.path, b.how())?)? {
            Some(why) => Err(format!("{why}.").into()),
            None => Ok(b),
        }
    }

    fn fixed(&self, b: &Base, db: &Connection) -> Result<Option<String>> {
        if b.options.read_only {
            return Ok(Some("Read only, by its Settings".into()));
        }
        let all = self.migrations(b, &self.paths())?;
        let (loose, pending) = self.fits(db, &all)?;
        Ok((!loose && pending > 0).then(|| "Read only: a migration is pending".into()))
    }

    /// Those of the project, and for a copy also the ones that were made on it.
    fn migrations(&self, b: &Base, paths: &Paths) -> Result<Vec<Migration>> {
        match &b.copy {
            Some(_) => migrations_in(&self.project.copy_folder(&b.key).join("migrations")),
            None => self.project.migrations(paths),
        }
    }

    /// Whether the tables of a database are not made by these migrations, and how many it lacks.
    fn fits(&self, db: &Connection, all: &[Migration]) -> Result<(bool, usize)> {
        let ran: BTreeSet<_> = schema::ran(db)?.into_iter().map(|(name, _)| name).collect();
        let shared = all.iter().filter(|m| ran.contains(&m.name)).count();
        // Without tables it is a new one, for whatever comes.
        let loose = if ran.is_empty() { !tables(db)?.is_empty() } else { shared == 0 && !all.is_empty() };
        Ok((loose, all.len() - shared))
    }

    fn wants_before(&self, b: &Base) -> bool {
        b.copy.is_none() && if b.options.before.is_empty() { self.general.before } else { b.options.before == "on" }
    }

    fn back_up(&self, b: &Base, why: &str, auto: bool) -> Result<String> {
        backups::make(&b.path, why, auto, b.options.keep.unwrap_or(self.general.keep), b.how())
    }

    fn databases(&self) -> Result<Value> {
        let (state, found) = (self.project.state(), self.project.scan());
        let paths = self.project.paths(&found);
        let main = self.project.main(&paths).map(|(key, _)| key);
        let own = self.project.migrations(&paths)?;
        let mut keys: Vec<String> = Vec::new();
        for key in main.iter().chain(&found.databases).chain(&state.files) {
            if !keys.contains(key) && (main.as_ref() == Some(key) || !state.hidden.contains(key)) && self.project.at(key).is_file() {
                keys.push(key.clone());
            }
        }
        let mut all = Vec::new();
        let missing = main.as_ref().map_or(keys.is_empty(), |m| !keys.contains(m));
        if missing && !own.is_empty() {
            all.push(json!({ "id": NONE, "name": main.clone().unwrap_or("No database yet".into()), "detail": "not created yet", "main": false, "copy": false, "ready": true, "loose": false }));
        }
        for key in keys {
            let b = self.base(&key)?;
            let loose = look(&b.path, How { wait: 200, ..b.how() }).and_then(|db| self.fits(&db, &own)).is_ok_and(|(loose, _)| loose);
            let detail = if Path::new(&key).is_absolute() { "outside the project" } else if loose && !own.is_empty() { "other tables" } else { "" };
            all.push(json!({ "id": key, "name": if b.options.name.is_empty() { &key } else { &b.options.name }, "detail": detail, "main": main.as_ref() == Some(&key), "copy": false, "ready": b.options.ready, "loose": loose }));
        }
        for (key, copy) in &state.copies {
            all.push(json!({ "id": key, "name": copy.name, "detail": "copy", "main": false, "copy": true, "ready": true, "loose": false }));
        }
        Ok(json!({ "paths": paths, "all": all }))
    }

    /// Something of SQLite in the project, to offer the card for it.
    fn find(&self) -> Result<Value> {
        let found = self.project.scan();
        let ours = found.migrations.iter().find(|f| migrations_in(&self.project.at(f)).is_ok_and(|all| all.iter().any(|m| is_name(&m.name))));
        answer(found.databases.first().or(ours).or(found.app.first()))
    }

    fn show(&self, key: &str) -> Result<Value> {
        let b = if key == NONE { self.base(key)? } else { self.file(key)? };
        let (found, state) = (self.project.scan(), self.project.state());
        let paths = self.project.paths(&found);
        let main = self.project.main(&paths).map(|(key, _)| key);
        let all = self.migrations(&b, &paths)?;
        let db = if key == NONE { None } else { Some(look(&b.path, b.how())?) };
        let (loose, pending) = db.as_ref().map_or(Ok((false, all.len())), |db| self.fits(db, &all))?;
        let ran = db.as_ref().filter(|_| !loose).map_or(Ok(vec![]), schema::ran)?;
        let behind = !loose && pending > 0;
        // The tables as they will be, unless those migrations do not even work in an empty database.
        let (next, error) = match behind.then(|| made(&all)) {
            Some(Ok(db)) => (Some(db), String::new()),
            Some(Err(e)) => (None, text(&e)),
            None => (None, String::new()),
        };
        let shown = match next.as_ref().or(db.as_ref()) {
            Some(db) => schema::read(db)?,
            None => schema::Schema::default(),
        };
        if db.is_some() && b.copy.is_none() && self.wants_daily(&b) && backups::due(&b.path, b.how()).unwrap_or(false) {
            // It opens without one too, as from a disk that cannot be written.
            let _ = self.back_up(&b, "Once a day", true);
        }
        let own = self.project.migrations(&paths)?;
        let page = db.as_ref().map_or(Ok(0), |db| one::<i64>(db, "PRAGMA page_size"))?;
        let pages = |what: &str| db.as_ref().map_or(Ok(0), |db| one::<i64>(db, &format!("PRAGMA {what}")));
        let undo = UNDO.lock().unwrap().get(&self.mark(key)).is_some_and(|u| u.files.iter().all(|(path, _, now)| read(path).as_deref() == Some(now)));
        let at: BTreeMap<_, _> = ran.iter().cloned().collect();
        let mut options = answer(&b.options)?;
        options["journal"] = if db.is_some() { file::journal_of(&b.path) } else { "wal" }.into();
        Ok(json!({
            "schema": shown,
            "places": self.places(&b, &paths, loose || all.is_empty(), &state),
            "error": error,
            "migrations": if loose { vec![] } else { all.iter().map(|m| json!({ "name": m.name, "file": self.project.rel(&m.path), "at": at.get(&m.name) })).collect::<Vec<_>>() },
            "others": ran.iter().filter(|(name, _)| !all.iter().any(|m| m.name == *name)).map(|(name, at)| json!({ "name": name, "at": at })).collect::<Vec<_>>(),
            "undo": undo,
            "database": b.shown,
            "loose": loose,
            "main": b.copy.is_none() && main.as_deref() == Some(key),
            "own": !own.is_empty(),
            "suggested": main.unwrap_or_default(),
            "copy": b.copy.as_ref().map(|c| &c.of_name),
            "ahead": b.copy.is_some() && !loose && all.iter().any(|m| !own.iter().any(|o| o.name == m.name)),
            "runs": self.project.runs(&paths),
            "paths": paths,
            "options": options,
            "size": page * pages("page_count")?,
            "free": page * pages("freelist_count")?,
            "version": rusqlite::version(),
        }))
    }

    fn wants_daily(&self, b: &Base) -> bool {
        match b.options.daily.as_str() {
            // Next to a file from elsewhere, only when that was asked for.
            "" => self.general.daily && !Path::new(&b.key).is_absolute(),
            own => own == "on",
        }
    }

    fn places(&self, b: &Base, paths: &Paths, own: bool, state: &State) -> Places {
        match &b.copy {
            Some(_) => json(&self.project.copy_folder(&b.key).join("diagram.json")),
            None if own => state.places.get(&b.key).cloned().unwrap_or_default(),
            None => json(&self.project.diagram(paths)),
        }
    }

    fn place(&self, key: &str, places: Places) -> Result<()> {
        let b = self.base(key)?;
        if b.copy.is_some() {
            return write(&self.project.copy_folder(key).join("diagram.json"), &diagram_text(&places));
        }
        let paths = self.paths();
        let all = self.migrations(&b, &paths)?;
        if all.is_empty() || (key != NONE && self.fits(&self.open(key)?, &all)?.0) {
            return self.project.change(|state| state.places.insert(key.into(), places)).map(drop);
        }
        let (path, text) = (self.project.diagram(&paths), diagram_text(&places));
        if read(&path).as_deref() == Some(&text) { Ok(()) } else { write(&path, &text) }
    }

    fn tables(&self, key: &str) -> Result<Value> {
        if key == NONE {
            return Ok(json!({ "schema": schema::Schema::default(), "counts": {} }));
        }
        let mut db = self.open(key)?;
        let shown = schema::read(&db)?;
        let end = Instant::now() + Duration::from_secs(3);
        let mut counts = BTreeMap::new();
        for name in shown.tables.iter().map(|t| &t.name).chain(shown.views.iter().map(|v| &v.name)) {
            let left = end.saturating_duration_since(Instant::now());
            // Nothing for one that takes too long, or cannot be read.
            let n = within(&mut db, left, |db| one::<i64>(db, &format!("SELECT count(*) FROM {}", file::q(name)))).ok().flatten();
            counts.insert(name.clone(), n);
        }
        Ok(json!({ "schema": shown, "counts": counts }))
    }

    fn rows(&self, key: &str, page: &Page) -> Result<Value> {
        let b = self.file(key)?;
        let db = look(&b.path, b.how())?;
        let mut found = rows::page(&db, page)?;
        found["fixed"] = if found["view"] == true { "This only reads other tables".into() } else { self.fixed(&b, &db)?.into() };
        Ok(found)
    }

    fn run(&self, key: &str, text: &str, values: &BTreeMap<String, String>, write: bool) -> Result<Value> {
        let b = if write { self.writable(key)? } else { self.file(key)? };
        let mut db = rows::open(&b.path, b.how(), write)?;
        let mark = self.mark(key);
        RUNS.lock().unwrap().insert(mark.clone(), db.get_interrupt_handle());
        let done = rows::run(&mut db, text, values, write);
        RUNS.lock().unwrap().remove(&mark);
        // To ask makes no sense where the answer would be no.
        if matches!(done, Err(Failure::Writes)) {
            self.writable(key)?;
        }
        done
    }

    fn test(&self, key: &str) -> Result<Value> {
        let b = self.file(key)?;
        let db = look(&b.path, b.how())?;
        let begin = Instant::now();
        let file: Vec<String> = db.prepare("PRAGMA quick_check(20)").and_then(|mut s| s.query_map([], |r| r.get(0))?.collect()).map_err(told)?;
        let rows = count(&db)?;
        type Lost = (String, Option<i64>, String, i64);
        let all: Vec<Lost> = db.prepare("SELECT \"table\", rowid, parent, fkid FROM pragma_foreign_key_check").and_then(|mut s| s.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect()).map_err(told)?;
        let lost: Vec<_> = all
            .iter()
            .take(5)
            .map(|(table, row, parent, id)| {
                let column: Option<String> = db.query_row("SELECT \"from\" FROM pragma_foreign_key_list(?1) WHERE id = ?2 ORDER BY seq", rusqlite::params![table, id], |r| r.get(0)).ok();
                let at = row.and_then(|row| rows::places(&db, table, &format!("rowid = {row}"), 1).ok()?.pop());
                json!({ "table": table, "parent": parent, "column": column, "where": at })
            })
            .collect();
        let own = self.migrations(&b, &self.paths())?;
        let (loose, pending) = self.fits(&db, &own)?;
        // What the migrations make, against what is there.
        let same = if loose || pending > 0 || own.is_empty() { None } else { Some(schema::mark(&db)? == schema::mark(&made(&own)?)?) };
        Ok(json!({ "file": file.iter().filter(|t| *t != "ok").collect::<Vec<_>>(), "rows": rows, "took": begin.elapsed().as_millis(), "lost": lost, "lostCount": all.len(), "loose": loose, "pending": pending, "migrations": own.len(), "same": same }))
    }

    /// Runs what is missing, after a backup if those are wanted.
    fn migrate(&self, key: &str, up_to: Option<&str>) -> Result<Value> {
        let b = self.may_change(key)?;
        let all = self.migrations(&b, &self.paths())?;
        let mut db = file::change(&b.path, b.how())?;
        if self.fits(&db, &all)?.0 {
            return Err(format!("{} has other tables than the project, so its migrations are not for it.", b.shown).into());
        }
        let why = up_to.map_or("Before a migration".into(), |m| format!("Before {}", title(m)));
        let backup = if self.wants_before(&b) { self.back_up(&b, &why, true)? } else { String::new() };
        let begin = Instant::now();
        run_migrations(&mut db, &all, up_to)?;
        UNDO.lock().unwrap().remove(&self.mark(key));
        Ok(json!({ "took": begin.elapsed().as_millis(), "backup": backup }))
    }

    /// Changes the tables: with a migration of the project, or directly in a file that is not made by them.
    fn apply(&self, key: &str, name: &str, code: &str, places: Places) -> Result<Value> {
        let b = self.may_change(key)?;
        let paths = self.paths();
        let all = self.migrations(&b, &paths)?;
        let mut db = file::change(&b.path, b.how())?;
        let (loose, pending) = self.fits(&db, &all)?;
        if !loose && pending > 0 {
            return Err("Run what is pending first, so the tables and the rows match.".into());
        }
        let backup = if self.wants_before(&b) { self.back_up(&b, &format!("Before {}", title(name)), true)? } else { String::new() };
        let begin = Instant::now();
        let mut files = Vec::new();
        if loose {
            let sql = code.to_owned();
            let (lost, _, views) = broken(&db)?;
            alter(&mut db, |db| {
                guarded(db, |_| true, |db| db.execute_batch(&sql))?;
                still_whole(db, lost, &views)
            })?;
            self.place(key, places)?;
        } else {
            if !is_name(name) {
                return Err("A migration needs a name of letters, numbers and dashes.".into());
            }
            let folder = if b.copy.is_some() { self.project.copy_folder(key).join("migrations") } else { self.project.at(&paths.migrations) };
            let path = folder.join(format!("{name}.sql"));
            if path.exists() {
                return Err(format!("{} is there already.", self.project.rel(&path)).into());
            }
            if let Some(last) = all.last().filter(|m| m.name.as_str() > name) {
                return Err(format!("It has to come after {}, which is the last one.", last.name).into());
            }
            write(&path, code)?;
            let next = [all, vec![Migration { name: name.into(), path: path.clone() }]].concat();
            if let Err(e) = run_migrations(&mut db, &next, None) {
                let _ = fs::remove_file(&path);
                return Err(e);
            }
            files.push((path, None, code.to_owned()));
            let diagram = if b.copy.is_some() { self.project.copy_folder(key).join("diagram.json") } else { self.project.diagram(&paths) };
            let (had, now) = (read(&diagram), diagram_text(&places));
            write(&diagram, &now)?;
            // Moving a table later does not count against Undo.
            let _ = had;
            if b.copy.is_none() {
                ignore(&b.path)?;
                if let Some(app) = self.project.first_files(&paths, key)? {
                    files.push((app.clone(), None, read(&app).unwrap_or_default()));
                }
            }
        }
        let mut undo = UNDO.lock().unwrap();
        undo.remove(&self.mark(key));
        if !backup.is_empty() {
            undo.insert(self.mark(key), Undo { backup, files });
        }
        Ok(json!({ "took": begin.elapsed().as_millis() }))
    }

    fn undo(&self, key: &str) -> Result<()> {
        let b = self.may_change(key)?;
        let mark = self.mark(key);
        let undo = UNDO.lock().unwrap().remove(&mark).ok_or("There is nothing to undo.")?;
        let from = backups::path_of(&b.path, &undo.backup)?;
        // This one more may not push out the one that it goes back to.
        backups::make(&b.path, "Before an undo", true, b.options.keep.unwrap_or(self.general.keep).max(1) + 1, b.how())?;
        file::replace(&b.path, &from, b.how())?;
        for (path, had, now) in undo.files {
            if read(&path).as_deref() != Some(&now) {
                continue;
            }
            match had {
                Some(text) => write(&path, &text)?,
                None => fs::remove_file(&path).map_err(err)?,
            }
        }
        Ok(())
    }

    /// Makes the tables of a file the project's: its first migration, which this file has already run.
    fn adopt(&self, key: &str, name: &str, places: &Places) -> Result<()> {
        let b = self.may_change(key)?;
        let paths = self.paths();
        if b.copy.is_some() || !self.project.migrations(&paths)?.is_empty() {
            return Err(format!("The project has migrations already, in {}.", paths.migrations).into());
        }
        if !is_name(name) {
            return Err("A migration needs a name of letters, numbers and dashes.".into());
        }
        let mut db = file::change(&b.path, b.how())?;
        if file::has(&db, "migrations")? {
            return Err("It has a table named migrations of its own, so another tool may already look after its tables.".into());
        }
        let path = self.project.at(&paths.migrations).join(format!("{name}.sql"));
        let sql = schema::source(&db)?;
        write(&path, &sql)?;
        let first = [Migration { name: name.into(), path: path.clone() }];
        // Another computer has to get the same from it.
        let done = made(&first).and_then(|_| {
            whole(&mut db, |db| {
                db.execute_batch("CREATE TABLE migrations (name TEXT PRIMARY KEY, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").map_err(told)?;
                db.execute("INSERT INTO migrations (name) VALUES (?1)", [name]).map_err(told).map(drop)
            })
        });
        if let Err(e) = done {
            let _ = fs::remove_file(&path);
            return Err(e);
        }
        write(&self.project.diagram(&paths), &diagram_text(places))?;
        if !Path::new(key).is_absolute() {
            ignore(&b.path)?;
        }
        self.project.first_files(&paths, key).map(drop)
    }

    /// What the setup of a database asks, answered with what was found. `chosen` is what was answered so far.
    fn setup(&self, key: &str, chosen: &SomePaths) -> Result<Value> {
        check_paths(chosen)?;
        let found = self.project.scan();
        let now = self.project.paths(&found);
        let main = self.project.main(&now).map(|(key, _)| key);
        let paths = Paths { migrations: chosen.migrations.clone().unwrap_or(now.migrations), app: chosen.app.clone().unwrap_or(now.app) };
        let all = self.project.migrations(&paths)?;
        let (names, error) = match made(&all) {
            Ok(db) => (tables(&db)?, String::new()),
            Err(e) => (vec![], text(&e)),
        };
        let b = self.base(key)?;
        let fits = if key == NONE {
            None
        } else {
            let db = self.open(key)?;
            let (loose, pending) = self.fits(&db, &all)?;
            Some(json!({ "loose": loose, "pending": pending, "tables": tables(&db)? }))
        };
        Ok(json!({
            "database": b.shown, "main": key != NONE && main.as_deref() == Some(key), "suggested": main.unwrap_or_default(), "options": b.options,
            "found": found, "paths": paths, "there": self.project.at(&paths.app).exists(), "runs": self.project.runs(&paths),
            "migrations": all.len(), "tables": names, "error": error, "fits": fits,
        }))
    }

    /// Ends the setup: keeps what was answered, and makes the database when it is a new one. Answers its key.
    fn ready(&self, key: &str, paths: &SomePaths, mut options: Value, create: Option<String>) -> Result<String> {
        check_paths(paths)?;
        let now = self.paths();
        let next = Paths { migrations: paths.migrations.clone().unwrap_or(now.migrations.clone()), app: paths.app.clone().unwrap_or(now.app.clone()) };
        options["ready"] = true.into();
        let key = match create {
            None => key.to_owned(),
            Some(name) => {
                let key = self.project.rel(&self.project.at(name.trim().replace('\\', "/").as_str()));
                if key.is_empty() || Path::new(&key).is_absolute() {
                    return Err("Give it a path inside the project.".into());
                }
                let path = self.project.at(&key);
                if path.exists() {
                    return Err(format!("{key} already exists. Open it from the menu.").into());
                }
                let all = self.project.migrations(&next)?;
                let done = file::create(&path, How { wait: 5000, foreign_keys: true }).and_then(|mut db| if all.is_empty() { Ok(()) } else { run_migrations(&mut db, &all, None) });
                if let Err(e) = done {
                    let _ = file::remove(&path);
                    return Err(e);
                }
                ignore(&path)?;
                self.remember(&key)?;
                key
            }
        };
        if next != now {
            self.project.save_paths(&next)?;
        }
        self.set(&key, options)?;
        Ok(key)
    }

    fn remember(&self, key: &str) -> Result<()> {
        self.project.change(|state| {
            state.hidden.retain(|k| k != key);
            if !state.files.iter().any(|k| k == key) {
                state.files.push(key.into());
            }
        })
    }

    fn choose(&self, path: &Path) -> Result<String> {
        let key = self.project.rel(path);
        if !path.is_file() {
            return Err(format!("{} is not there.", path.display()).into());
        }
        // An empty file is a database without tables.
        if path.metadata().map_err(err)?.len() > 0 && !is_sqlite(path) {
            return Err(format!("{} is not an SQLite database, or it is one of Deno KV.", path.display()).into());
        }
        self.remember(&key)?;
        Ok(key)
    }

    fn forget(&self, key: &str) -> Result<()> {
        if self.project.state().copies.contains_key(key) {
            let folder = self.project.copy_folder(key);
            if folder.exists() {
                fs::remove_dir_all(folder).map_err(err)?;
            }
        }
        UNDO.lock().unwrap().remove(&self.mark(key));
        self.project.change(|state| {
            if state.copies.remove(key).is_some() {
                state.options.remove(key);
            } else {
                state.files.retain(|k| k != key);
                state.hidden.push(key.into());
            }
        })
    }

    fn copy(&self, key: &str, backup: Option<&str>) -> Result<String> {
        let b = self.file(key)?;
        let state = self.project.state();
        let mut next = 1 + state.copies.keys().filter_map(|k| k[2..].parse::<u32>().ok()).max().unwrap_or(0);
        fs::create_dir_all(self.project.dir.join("copies")).map_err(err)?;
        // Another copy that is made now may have this number.
        let (made, folder) = loop {
            let made = format!("c:{next}");
            let folder = self.project.copy_folder(&made);
            match fs::create_dir(&folder) {
                Ok(()) => break (made, folder),
                Err(e) if e.kind() == ErrorKind::AlreadyExists => next += 1,
                Err(e) => return Err(err(e)),
            }
        };
        let from = backup.map_or(Ok(b.path.clone()), |name| backups::path_of(&b.path, name))?;
        file::snapshot(&from, &folder.join("copy.db"), b.how())?;
        let paths = self.paths();
        let all = self.migrations(&b, &paths)?;
        let loose = self.fits(&look(&from, b.how())?, &all)?.0;
        for m in &all {
            write(&folder.join("migrations").join(format!("{}.sql", m.name)), &m.text()?)?;
        }
        write(&folder.join("diagram.json"), &diagram_text(&self.places(&b, &paths, loose || all.is_empty(), &state)))?;
        let name = if b.options.name.is_empty() { &b.shown } else { &b.options.name };
        let name = if backup.is_some() { format!("Backup of {name}") } else { format!("Copy of {name}") };
        let of = b.copy.as_ref().map_or(b.key.clone(), |c| c.of.clone());
        let of_name = b.copy.as_ref().map_or(b.shown.clone(), |c| c.of_name.clone());
        self.project.change(|state| state.copies.insert(made.clone(), Copy { of, name, of_name }))?;
        Ok(made)
    }

    /// Gives the project the migrations that were made on a copy. Answers the database that it is a copy of.
    fn keep(&self, key: &str) -> Result<String> {
        let b = self.file(key)?;
        let copy = b.copy.as_ref().ok_or("This is not a copy.")?;
        let paths = self.paths();
        let (own, all) = (self.project.migrations(&paths)?, self.migrations(&b, &paths)?);
        for m in &own {
            match all.iter().find(|c| c.name == m.name) {
                Some(c) if c.text()? == m.text()? => {}
                _ => return Err(format!("{} changed in the project since this copy was made. Make a new copy to keep both.", m.name).into()),
            }
        }
        for m in all.iter().filter(|m| !own.iter().any(|o| o.name == m.name)) {
            write(&self.project.at(&paths.migrations).join(format!("{}.sql", m.name)), &m.text()?)?;
        }
        if let Some(text) = read(&self.project.copy_folder(key).join("diagram.json")) {
            write(&self.project.diagram(&paths), &text)?;
        }
        self.project.first_files(&paths, &copy.of)?;
        Ok(if self.project.at(&copy.of).is_file() { copy.of.clone() } else { key.into() })
    }

    fn back(&self, key: &str, name: &str) -> Result<()> {
        let b = self.may_change(key)?;
        let from = backups::path_of(&b.path, name)?;
        // The backup that is made first may push this one out.
        let spare = self.project.dir.join(format!("back-{}.db", std::process::id()));
        let _ = file::remove(&spare);
        file::snapshot(&from, &spare, b.how())?;
        let done = self.back_up(&b, "Before a restore", true).and_then(|_| file::replace(&b.path, &spare, b.how()));
        file::remove(&spare)?;
        UNDO.lock().unwrap().remove(&self.mark(key));
        done
    }

    /// Writes the file again without its free space. Answers how many bytes it lost.
    fn compact(&self, key: &str) -> Result<Value> {
        let b = self.may_change(key)?;
        let db = file::change(&b.path, b.how())?;
        let size = || Ok::<_, Failure>(one::<i64>(&db, "PRAGMA page_count")? * one::<i64>(&db, "PRAGMA page_size")?);
        let was = size()?;
        db.execute_batch("VACUUM").map_err(told)?;
        answer(was - size()?)
    }

    /// Deletes every row.
    fn empty(&self, key: &str) -> Result<()> {
        let b = self.writable(key)?;
        if b.copy.is_none() {
            self.back_up(&b, "Before rows were deleted", true)?;
        }
        alter(&mut file::change(&b.path, b.how())?, |db| {
            for table in tables(db)? {
                db.execute(&format!("DELETE FROM {}", file::q(&table)), []).map_err(told)?;
            }
            Ok(())
        })
    }

    /// As a new one: without tables, and with its migrations still to run.
    fn clear(&self, key: &str) -> Result<()> {
        let b = self.may_change(key)?;
        if b.copy.is_none() {
            self.back_up(&b, "Before it was cleared", true)?;
        }
        let mut db = file::change(&b.path, b.how())?;
        alter(&mut db, |db| {
            let drops: Vec<String> = db
                .prepare("SELECT 'DROP ' || s.type || ' ' || '\"' || replace(s.name, '\"', '\"\"') || '\"' FROM sqlite_schema s LEFT JOIN pragma_table_list l ON l.schema = 'main' AND l.name = s.name WHERE s.type IN ('view', 'trigger', 'table') AND s.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND coalesce(l.type, '') <> 'shadow' ORDER BY s.type DESC")
                .and_then(|mut s| s.query_map([], |r| r.get(0))?.collect())
                .map_err(told)?;
            // Triggers go with their tables, and views are last by then.
            for sql in drops {
                db.execute_batch(&sql.replacen("DROP trigger ", "DROP TRIGGER IF EXISTS ", 1)).map_err(told)?;
            }
            Ok(())
        })?;
        db.execute_batch("VACUUM").map_err(told)?;
        UNDO.lock().unwrap().remove(&self.mark(key));
        Ok(())
    }

    fn remove_file(&self, key: &str) -> Result<()> {
        let b = self.may_change(key)?;
        if b.copy.is_some() {
            return self.forget(key);
        }
        if self.project.main(&self.paths()).is_some_and(|(main, _)| main == key) {
            return Err("The app uses it. Choose another one for the app first.".into());
        }
        self.back_up(&b, "Before it was deleted", false)?;
        file::remove(&b.path)?;
        self.renamed(key, None)
    }

    fn rename(&self, key: &str, to: &str) -> Result<String> {
        let b = self.file(key)?;
        let next = self.project.rel(&self.project.at(to.trim().replace('\\', "/").as_str()));
        if b.copy.is_some() || next.is_empty() || Path::new(&next).is_absolute() {
            return Err("Give it a path inside the project.".into());
        }
        let path = self.project.at(&next);
        if path.exists() {
            return Err(format!("{next} cannot be its name: there is one already.").into());
        }
        let paths = self.paths();
        let main = self.project.main(&paths).is_some_and(|(main, _)| main == key);
        file::rename(&b.path, &path, b.how())?;
        if main {
            self.project.set_main(&paths, &next)?;
        }
        ignore(&path)?;
        self.renamed(key, Some(&next))?;
        backups::moved(&b.path, &path).map_err(|e| format!("It is {next} now, but its backups could not follow: {}", text(&e)))?;
        Ok(next)
    }

    /// A new name for a database in what is remembered of it, or none.
    fn renamed(&self, from: &str, to: Option<&str>) -> Result<()> {
        UNDO.lock().unwrap().remove(&self.mark(from));
        self.project.change(|state| {
            state.files.retain(|k| k != from);
            let (options, places) = (state.options.remove(from), state.places.remove(from));
            if let Some(to) = to {
                state.files.push(to.into());
                state.hidden.retain(|k| k != to);
                state.options.extend(options.map(|o| (to.into(), o)));
                state.places.extend(places.map(|p| (to.into(), p)));
                for copy in state.copies.values_mut().filter(|c| c.of == from) {
                    copy.of = to.into();
                    copy.of_name = to.into();
                }
            }
        })
    }

    fn set(&self, key: &str, part: Value) -> Result<()> {
        if let Some(mode) = part["journal"].as_str() {
            let b = self.may_change(key)?;
            file::journal(&file::change(&b.path, b.how())?, mode)?;
        }
        self.project.change(|state| {
            let mut now = answer(state.options.get(key).cloned().unwrap_or_default())?;
            for (name, value) in part.as_object().into_iter().flatten() {
                now[name] = value.clone();
            }
            state.options.insert(key.into(), serde_json::from_value(now).map_err(err)?);
            Ok(())
        })?
    }

    /// Uses other files, or moves the ones there are.
    fn set_paths(&self, part: &SomePaths) -> Result<()> {
        check_paths(part)?;
        let now = self.paths();
        let next = Paths { migrations: part.migrations.clone().unwrap_or(now.migrations.clone()), app: part.app.clone().unwrap_or(now.app.clone()) };
        let own = self.project.migrations(&now)?;
        let go = |from: PathBuf, to: PathBuf| -> Result<()> {
            if from == to || !from.exists() || to.exists() {
                return Ok(());
            }
            fs::create_dir_all(to.parent().unwrap_or(Path::new("."))).map_err(err)?;
            fs::rename(from, to).map_err(err)
        };
        let mut moves = false;
        if now.migrations != next.migrations && !self.project.at(&next.migrations).exists() {
            for m in own {
                go(m.path.clone(), self.project.at(&next.migrations).join(m.path.file_name().unwrap_or_default()))?;
            }
            // Only if nothing else is in it.
            let _ = fs::remove_dir(self.project.at(&now.migrations));
            moves = true;
        }
        if now.app != next.app {
            moves |= !self.project.at(&next.app).exists();
            go(self.project.at(&now.app), self.project.at(&next.app))?;
            go(self.project.diagram(&now), self.project.diagram(&next))?;
            let calls = |p: &Paths| self.project.at(folder_of(&p.app)).join("queries");
            go(calls(&now), calls(&next))?;
        }
        if moves && let Some(text) = read(&self.project.at(&next.app)) {
            let changed = moved(&text, &now, &next);
            if changed != text {
                write(&self.project.at(&next.app), &changed)?;
            }
        }
        self.project.save_paths(&next)
    }

    /// Changes when the files that say what the tables are do.
    fn stamp(&self, key: &str) -> Result<String> {
        let paths = self.paths();
        let b = self.base(key)?;
        let of = |p: &Path| p.metadata().map_or(String::new(), |m| format!("{:?} {}", m.modified().ok(), m.len()));
        let all: Vec<_> = self.migrations(&b, &paths)?.iter().map(|m| format!("{} {}", m.name, of(&m.path))).collect();
        Ok(format!("{paths:?} {} {}", of(&self.project.at(&paths.app)), all.join("|")))
    }
}

impl Base {
    fn how(&self) -> How {
        How { wait: self.options.wait, foreign_keys: self.options.foreign_keys }
    }
}

/// `add-orders` of `2026-12-23--001--add-orders`.
fn title(name: &str) -> &str {
    if is_name(name) { &name[17..] } else { name }
}
