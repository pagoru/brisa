//! Whole databases as SQL: the backups, the copies, and the files that go out and come in. A backup is what `mysqldump`
//! would write, in gzip, with a first line that says what it is of.

use super::super::{Failure, Result};
use super::{Conn, Value, is_binary, lost, name, place::{Db, General, Options, RAN, err}, tables};
use flate2::{Compression, bufread::{GzDecoder, MultiGzDecoder}, write::GzEncoder};
use mysql_async::{Row, prelude::Queryable};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{self, BufRead, BufReader, BufWriter, Read, Write},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

const MARK: &str = "-- brisa ";
const END: &str = ".sql.gz";
/// Bytes of rows that go in one statement, more or less.
const BATCH: usize = 512 << 10;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct About {
    /// The database in Brisa, its name on the server and when, in milliseconds.
    id: String,
    database: String,
    pub at: u64,
    pub why: String,
    /// Made by Brisa, which deletes the oldest ones.
    pub auto: bool,
    pub rows: u64,
    /// What each table adds up to, to tell whether it changed.
    sums: BTreeMap<String, String>,
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

fn io(e: io::Error) -> Failure {
    match e.kind() {
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => "The disk is full.".into(),
        _ => err(e),
    }
}

/// `CHECKSUM TABLE` of each: it reads every row.
async fn sums(conn: &mut Conn, database: &str) -> Result<BTreeMap<String, String>> {
    let all = tables::list(conn, database).await?;
    let names: Vec<_> = all.iter().filter(|t| !t.view).map(|t| format!("{}.{}", name(database), name(&t.name))).collect();
    if names.is_empty() {
        return Ok(BTreeMap::new());
    }
    let found: Vec<(String, Option<String>)> = conn.query(format!("CHECKSUM TABLE {}", names.join(", "))).await?;
    let own = format!("{database}.");
    Ok(found.into_iter().map(|(table, sum)| (table.strip_prefix(&own).unwrap_or(&table).to_owned(), sum.unwrap_or_default())).collect())
}

/// A value in SQL, as bytes: a text may not be in UTF-8.
fn write_value(out: &mut Vec<u8>, value: &Value, binary: bool, number: bool) {
    match value {
        Value::NULL => out.extend_from_slice(b"NULL"),
        Value::Bytes(bytes) if number => out.extend_from_slice(bytes),
        Value::Bytes(bytes) if binary && bytes.is_empty() => out.extend_from_slice(b"''"),
        Value::Bytes(bytes) if binary => out.extend_from_slice(super::hex(bytes).as_bytes()),
        Value::Bytes(bytes) => {
            out.push(b'\'');
            for b in bytes {
                match b {
                    b'\'' => out.extend_from_slice(b"''"),
                    b'\\' => out.extend_from_slice(b"\\\\"),
                    0 => out.extend_from_slice(b"\\0"),
                    b'\n' => out.extend_from_slice(b"\\n"),
                    b'\r' => out.extend_from_slice(b"\\r"),
                    0x1a => out.extend_from_slice(b"\\Z"),
                    b => out.push(*b),
                }
            }
            out.push(b'\'');
        }
        other => out.extend_from_slice(other.as_sql(false).as_bytes()),
    }
}

/// Writes all of a database, as it is at one moment. The app goes on writing meanwhile. Answers how many rows.
pub async fn write(conn: &mut Conn, database: &str, out: &mut impl Write) -> Result<u64> {
    conn.query_drop("SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ").await?;
    conn.query_drop("SET SESSION time_zone = '+00:00'").await?;
    conn.query_drop("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY").await?;
    let all = tables::list(conn, database).await?;
    let ran: Option<String> = conn.exec_first("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?", (database, RAN)).await?;
    writeln!(
        out,
        "SET NAMES utf8mb4;\nSET SESSION time_zone = '+00:00';\nSET SESSION foreign_key_checks = 0;\nSET SESSION unique_checks = 0;\nSET SESSION sql_mode = 'NO_AUTO_VALUE_ON_ZERO';\n"
    )
    .map_err(io)?;
    let mut count = 0;
    for table in all.iter().filter(|t| !t.view).map(|t| t.name.as_str()).chain(ran.as_deref()) {
        let made = tables::create(conn, "TABLE", database, table).await?;
        writeln!(out, "DROP TABLE IF EXISTS {};\n{made};\n", name(table)).map_err(io)?;
        count += write_rows(conn, database, table, out).await? * u64::from(table != RAN);
    }
    for view in all.iter().filter(|t| t.view) {
        writeln!(out, "DROP VIEW IF EXISTS {};", name(&view.name)).map_err(io)?;
    }
    write_routines(conn, database, out).await?;
    for view in tables::views(conn, database, &all).await? {
        writeln!(out, "{view};\n").map_err(io)?;
    }
    writeln!(out, "SET SESSION foreign_key_checks = 1;\nSET SESSION unique_checks = 1;").map_err(io)?;
    conn.query_drop("COMMIT").await?;
    Ok(count)
}

async fn write_rows(conn: &mut Conn, database: &str, table: &str, out: &mut impl Write) -> Result<u64> {
    // Those that the server fills in cannot be given.
    let all: Vec<(String, String, String)> = conn
        .exec("SELECT COLUMN_NAME, EXTRA, DATA_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION", (database, table))
        .await?;
    let given = |extra: &str| !extra.to_uppercase().split(' ').any(|w| w == "GENERATED" || w == "VIRTUAL" || w == "PERSISTENT" || w == "STORED");
    let all: Vec<_> = all.iter().filter(|(_, extra, _)| given(extra)).collect();
    let names: Vec<_> = all.iter().map(|(n, ..)| name(n)).collect();
    // A FLOAT comes with six digits. As a DOUBLE it comes with all that it has.
    let read: Vec<_> = all.iter().zip(&names).map(|((.., kind), n)| if kind.eq_ignore_ascii_case("float") { format!("{n} + 0E0") } else { n.clone() }).collect();
    if names.is_empty() {
        return Ok(0);
    }
    let list = names.join(", ");
    let mut found = conn.query_iter(format!("SELECT {} FROM {}.{}", read.join(", "), name(database), name(table))).await?;
    let columns = found.columns_ref().to_vec();
    let kinds: Vec<_> = columns.iter().map(|c| (is_binary(c), super::head(c).number)).collect();
    let start = format!("INSERT INTO {} ({list}) VALUES\n", name(table));
    let mut text = Vec::new();
    let mut count = 0;
    while let Some(row) = found.next().await? {
        text.extend_from_slice(if text.is_empty() { start.as_bytes() } else { b",\n" });
        text.push(b'(');
        for (i, (value, (binary, number))) in row.unwrap().iter().zip(&kinds).enumerate() {
            if i > 0 {
                text.push(b',');
            }
            write_value(&mut text, value, *binary, *number);
        }
        text.push(b')');
        count += 1;
        if text.len() > BATCH {
            text.extend_from_slice(b";\n");
            out.write_all(&text).map_err(io)?;
            text.clear();
        }
    }
    found.drop_result().await?;
    if !text.is_empty() {
        text.extend_from_slice(b";\n");
        out.write_all(&text).map_err(io)?;
    }
    writeln!(out).map_err(io)?;
    Ok(count)
}

/// Triggers, functions and procedures. Their bodies have semicolons, so they end in another mark.
async fn write_routines(conn: &mut Conn, database: &str, out: &mut impl Write) -> Result<()> {
    let mut all: Vec<(String, String)> = conn
        .exec("SELECT ROUTINE_TYPE, ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? ORDER BY ROUTINE_TYPE, ROUTINE_NAME", (database,))
        .await?;
    all.retain(|(kind, _)| matches!(kind.as_str(), "FUNCTION" | "PROCEDURE"));
    let triggers: Vec<String> = conn.exec("SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? ORDER BY EVENT_OBJECT_TABLE, ACTION_ORDER", (database,)).await?;
    all.extend(triggers.into_iter().map(|t| ("TRIGGER".to_owned(), t)));
    if all.is_empty() {
        return Ok(());
    }
    writeln!(out, "DELIMITER ;;").map_err(io)?;
    for (kind, routine) in all {
        let made = tables::create(conn, &kind, database, &routine).await?.replace(&format!("{}.", name(database)), "");
        writeln!(out, "DROP {kind} IF EXISTS {} ;;\n{made} ;;", name(&routine)).map_err(io)?;
    }
    writeln!(out, "DELIMITER ;\n").map_err(io)
}

/// A file that is only there once all of it is.
struct Part(PathBuf);
impl Part {
    fn of(path: &Path) -> Self {
        Self(path.with_extension(format!("part{}", std::process::id())))
    }
}
impl Drop for Part {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

fn private(path: &Path) -> io::Result<File> {
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    // It has all that the database has.
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(path)
}

/// One file with all of it, in gzip unless it is named otherwise.
pub async fn write_file(db: &Db, path: &Path, about: Option<About>) -> Result<About> {
    let part = Part::of(path);
    let mut conn = db.reader().await?;
    let mut about = about.unwrap_or_default();
    let zipped = path.extension().is_some_and(|e| e == "gz");
    let body = Part(part.0.with_extension("body"));
    let file = BufWriter::new(private(&body.0).map_err(io)?);
    let rows = if zipped {
        let mut out = GzEncoder::new(file, Compression::default());
        let rows = write(&mut conn, &db.database, &mut out).await?;
        out.finish().and_then(|mut f| f.flush()).map_err(io)?;
        rows
    } else {
        let mut out = file;
        let rows = write(&mut conn, &db.database, &mut out).await?;
        out.flush().map_err(io)?;
        rows
    };
    about.rows = rows;
    let mut whole = private(&part.0).map_err(io)?;
    if zipped {
        // A piece of its own, so that a list of backups reads only this.
        let mut head = GzEncoder::new(&mut whole, Compression::default());
        writeln!(head, "{MARK}{}", serde_json::to_string(&about).map_err(err)?).map_err(io)?;
        head.finish().map_err(io)?;
    }
    io::copy(&mut File::open(&body.0).map_err(io)?, &mut whole).map_err(io)?;
    whole.sync_all().map_err(io)?;
    fs::rename(&part.0, path).map_err(io)?;
    let _ = conn.disconnect().await;
    Ok(about)
}

fn about(path: &Path) -> Option<About> {
    let mut line = String::new();
    BufReader::new(GzDecoder::new(BufReader::new(File::open(path).ok()?))).read_line(&mut line).ok()?;
    serde_json::from_str(line.strip_prefix(MARK)?).ok()
}

#[derive(Debug, Serialize)]
pub struct Backup {
    pub name: String,
    pub at: u64,
    pub why: String,
    pub size: u64,
    pub rows: u64,
    /// How many tables changed since. `None` where that would read too much.
    pub since: Option<usize>,
    #[serde(skip)]
    auto: bool,
    #[serde(skip)]
    sums: BTreeMap<String, String>,
}

/// The newest first.
fn listed(db: &Db) -> Result<Vec<Backup>> {
    let folder = db.backups()?;
    let mut all: Vec<Backup> = Vec::new();
    for file in fs::read_dir(&folder).into_iter().flatten().flatten() {
        let name = file.file_name().to_string_lossy().into_owned();
        if !name.ends_with(END) {
            continue;
        }
        if let Some(a) = about(&file.path()).filter(|a| a.id == db.id) {
            all.push(Backup { name, at: a.at, why: a.why, size: file.metadata().map_or(0, |m| m.len()), rows: a.rows, since: None, auto: a.auto, sums: a.sums });
        }
    }
    all.sort_by_key(|b| std::cmp::Reverse(b.at));
    Ok(all)
}

fn differ(a: &BTreeMap<String, String>, b: &BTreeMap<String, String>) -> usize {
    let names: std::collections::BTreeSet<_> = a.keys().chain(b.keys()).collect();
    names.into_iter().filter(|n| a.get(*n) != b.get(*n)).count()
}

pub async fn list(db: &Db) -> Result<Vec<Backup>> {
    let mut all = listed(db)?;
    if !all.is_empty() && size(db).await? <= db.saved.options.most << 20 {
        let mut conn = db.reader().await?;
        let now = sums(&mut conn, &db.database).await?;
        for b in &mut all {
            b.since = Some(differ(&b.sums, &now));
        }
    }
    Ok(all)
}

/// Bytes, as far as the server knows.
pub async fn size(db: &Db) -> Result<u64> {
    let mut conn = db.reader().await?;
    tables::live(&mut conn).await;
    let all = tables::list(&mut conn, &db.database).await?;
    Ok(all.iter().map(|t| t.data + t.index).sum())
}

/// The path of one, which has to be of this database.
pub fn found(db: &Db, name: &str) -> Result<PathBuf> {
    if name.contains(['/', '\\']) || !name.ends_with(END) {
        return Err("This is not a backup.".into());
    }
    let path = db.backups()?.join(name);
    if about(&path).is_some_and(|a| a.id == db.id) { Ok(path) } else { Err("This backup is gone.".into()) }
}

/// Backs up all of it. Answers the name.
pub async fn keep(db: &Db, why: &str, auto: bool, general: General) -> Result<String> {
    let folder = db.backups()?;
    fs::create_dir_all(&folder).map_err(io)?;
    if folder.starts_with(&db.root) {
        super::place::ignore(&folder.with_file_name(".gitignore"), "backups/")?;
    }
    let at = now();
    let mut conn = db.reader().await?;
    let sums = sums(&mut conn, &db.database).await?;
    let _ = conn.disconnect().await;
    let plain: String = db.database.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    let name = format!("{plain}-{at}{END}");
    let about = About { id: db.id.clone(), database: db.database.clone(), at, why: why.into(), auto, rows: 0, sums };
    write_file(db, &folder.join(&name), Some(about)).await?;
    let left = db.saved.options.keep.unwrap_or(general.keep).max(1);
    // Not the one that Undo needs.
    let undo = db.saved.undo.as_ref().map(|u| u.backup.clone()).unwrap_or_default();
    for old in listed(db)?.into_iter().filter(|b| b.auto).skip(left).filter(|b| b.name != undo) {
        let _ = fs::remove_file(folder.join(old.name));
    }
    Ok(name)
}

/// Before the tables change, where that is on and it is not too big. `None` when none was made.
pub async fn before(db: &Db, why: &str, general: General) -> Result<Option<String>> {
    let o = &db.saved.options;
    if db.saved.copy.is_some() || !Options::on(&o.before, general.before) || size(db).await? > o.most << 20 {
        return Ok(None);
    }
    keep(db, why, true, general).await.map(Some)
}

const DAY: u64 = 86_400_000;

/// Once a day, if something changed since the last backup.
pub async fn daily(db: &Db, general: General) -> Result<bool> {
    let o = &db.saved.options;
    if db.saved.copy.is_some() || !db.saved.ready || !Options::on(&o.daily, general.daily) {
        return Ok(false);
    }
    let last = listed(db)?.into_iter().next();
    if last.as_ref().is_some_and(|b| b.at + DAY > now()) {
        return Ok(false);
    }
    let bytes = size(db).await?;
    if bytes > o.most << 20 {
        return Ok(false);
    }
    let mut conn = db.reader().await?;
    let now = sums(&mut conn, &db.database).await?;
    if now.is_empty() || last.is_some_and(|b| b.sums == now) {
        return Ok(false);
    }
    keep(db, "Once a day", true, general).await.map(|_| true)
}

/// Reads statements from a dump, one by one: it may be bigger than the memory.
pub struct Statements<R> {
    from: R,
    text: Vec<u8>,
    at: usize,
    inside: Inside,
    /// So far there is only space and comments.
    blank: bool,
    end: Vec<u8>,
}

#[derive(Clone, Copy, PartialEq)]
enum Inside {
    Nothing,
    Quote(u8),
    Line,
    Block,
}

impl<R: BufRead> Statements<R> {
    pub fn new(from: R) -> Self {
        Self { from, text: Vec::new(), at: 0, inside: Inside::Nothing, blank: true, end: b";".to_vec() }
    }

    fn take(&mut self, skip: usize) -> Option<Vec<u8>> {
        let text: Vec<u8> = self.text.drain(..self.at).collect();
        self.text.drain(..skip.min(self.text.len()));
        self.at = 0;
        self.inside = Inside::Nothing;
        (!std::mem::replace(&mut self.blank, true)).then_some(text)
    }

    pub fn next(&mut self) -> io::Result<Option<Vec<u8>>> {
        loop {
            while self.at < self.text.len() {
                let rest = &self.text[self.at..];
                let b = rest[0];
                match self.inside {
                    Inside::Quote(q) if b == b'\\' && q != b'`' => self.at += 2,
                    Inside::Quote(q) => {
                        if b == q {
                            self.inside = Inside::Nothing;
                        }
                        self.at += 1;
                    }
                    Inside::Line => {
                        if b == b'\n' {
                            self.inside = Inside::Nothing;
                        }
                        self.at += 1;
                    }
                    Inside::Block if rest.starts_with(b"*/") => {
                        self.inside = Inside::Nothing;
                        self.at += 2;
                    }
                    Inside::Block => self.at += 1,
                    Inside::Nothing => {
                        let words = |n: usize| rest.get(..n).map(<[u8]>::to_ascii_lowercase);
                        if self.blank && words(10).is_some_and(|w| w == b"delimiter ") {
                            let line = rest.iter().position(|b| *b == b'\n').unwrap_or(rest.len());
                            self.end = rest[10..line].trim_ascii().to_vec();
                            if self.end.is_empty() {
                                self.end = b";".to_vec();
                            }
                            self.at += line;
                            self.take(0);
                        } else if rest.starts_with(&self.end) {
                            if let Some(text) = self.take(self.end.len()) {
                                return Ok(Some(text));
                            }
                        } else if b == b'#' || (rest.starts_with(b"--") && rest.get(2).is_none_or(u8::is_ascii_whitespace)) {
                            self.inside = Inside::Line;
                            self.at += 1;
                        } else if rest.starts_with(b"/*") {
                            // MySQL runs these.
                            self.blank &= !rest.starts_with(b"/*!") && !rest.starts_with(b"/*M!");
                            self.inside = Inside::Block;
                            self.at += 2;
                        } else {
                            self.blank &= b.is_ascii_whitespace();
                            if matches!(b, b'\'' | b'"' | b'`') {
                                self.inside = Inside::Quote(b);
                            }
                            self.at += 1;
                        }
                    }
                }
            }
            if self.blank && self.inside == Inside::Nothing {
                self.take(0);
            }
            if self.from.read_until(b'\n', &mut self.text)? == 0 {
                self.at = self.text.len();
                return Ok(self.take(0));
            }
        }
    }
}

/// The first words of a statement, lowercase, without its comments.
fn words(text: &[u8]) -> String {
    let start = String::from_utf8_lossy(&text[..text.len().min(4000)]).into_owned();
    super::sql::statements(&start).first().map(|s| start[s.range.clone()].to_lowercase()).unwrap_or_default()
}

#[derive(Debug, PartialEq)]
enum Kind {
    Runs,
    /// The place in the log of the server that it came from, which is not for this one.
    Skipped,
    /// It chooses a database, or makes or drops one.
    Elsewhere,
}

/// What to do with a statement, by how it starts: further in there is the text of rows, which can say anything.
fn kind(words: &str) -> Kind {
    // MySQL runs what is in `/*!40000 … */`.
    let inner = words.strip_prefix("/*!").or_else(|| words.strip_prefix("/*m!"));
    let start = inner.map_or(words, |rest| rest.trim_start_matches(|c: char| c.is_ascii_digit()).trim_start());
    let mut first = start.split_ascii_whitespace();
    let (verb, what) = (first.next().unwrap_or_default(), first.next().unwrap_or_default());
    match verb {
        "set" if ["gtid_purged", "sql_log_bin"].iter().any(|it| start.contains(it)) => Kind::Skipped,
        "use" => Kind::Elsewhere,
        "create" | "drop" if matches!(what, "database" | "schema") => Kind::Elsewhere,
        _ => Kind::Runs,
    }
}

/// Runs a dump in the database that a connection is in. One that would go to another database stops it.
async fn load(conn: &mut Conn, from: impl BufRead) -> Result<()> {
    let mut all = Statements::new(from);
    while let Some(text) = all.next().map_err(|e| format!("This file cannot be read: {e}"))? {
        let first = words(&text);
        match kind(&first) {
            Kind::Runs => {}
            Kind::Skipped => continue,
            Kind::Elsewhere => return Err("This file chooses a database by itself. Export one database, without its name, to load it here.".into()),
        }
        conn.query_drop(text).await.map_err(|e| match Failure::from(e) {
            Failure::Message { message } => Failure::from(format!("{message}, at \"{}\"", first.chars().take(80).collect::<String>().replace('\n', " "))),
            e => e,
        })?;
    }
    Ok(())
}

fn reader(path: &Path) -> Result<Box<dyn BufRead + Send>> {
    let mut file = BufReader::new(File::open(path).map_err(|e| format!("{}: {e}", path.display()))?);
    let zipped = file.fill_buf().map_err(io)?.starts_with(&[0x1f, 0x8b]);
    Ok(if zipped { Box::new(BufReader::new(MultiGzDecoder::new(file))) } else { Box::new(file) })
}

pub async fn empty(conn: &mut Conn, database: &str) -> Result<()> {
    conn.query_drop("SET SESSION foreign_key_checks = 0").await?;
    let mut all: Vec<_> = tables::list(conn, database).await?.into_iter().map(|t| (t.view, t.name)).collect();
    all.push((false, RAN.into()));
    for (view, table) in all {
        conn.query_drop(format!("DROP {} IF EXISTS {}.{}", if view { "VIEW" } else { "TABLE" }, name(database), name(&table))).await?;
    }
    Ok(conn.query_drop("SET SESSION foreign_key_checks = 1").await?)
}

/// Loads a file into a database, which `clean` empties first.
pub async fn read_file(db: &Db, path: &Path, clean: bool) -> Result<()> {
    let from = reader(path)?;
    let mut conn = db.writer().await?;
    if clean {
        empty(&mut conn, &db.database).await?;
    }
    load(&mut conn, from).await?;
    let _ = conn.disconnect().await;
    Ok(())
}

/// Puts a database back as a backup has it. If that fails, back to how it was.
pub async fn restore(db: &Db, path: &Path, why: &str, clean: bool, general: General) -> Result<()> {
    // A bad file is found before anything is dropped.
    io::copy(&mut reader(path)?.take(u64::MAX), &mut io::sink()).map_err(|e| format!("This file is damaged: {e}"))?;
    let safe = if db.saved.copy.is_some() { None } else { Some(keep(db, why, true, general).await?) };
    let Err(e) = read_file(db, path, clean).await else { return Ok(()) };
    let Some(safe) = safe else { return Err(e) };
    let back = read_file(db, &db.backups()?.join(&safe), true).await;
    let said = match e {
        Failure::Message { message } | Failure::Lost { message } => message,
        _ => "It was stopped.".into(),
    };
    Err(match back {
        Ok(()) => format!("{said} The database is as it was.").into(),
        Err(_) => lost(&format!("{said} It could not be put back either: restore the backup \"{why}\" once the server answers.")),
    })
}

/// Another database on a server, to load something into.
pub async fn new_database(conn: &mut Conn, base: &str) -> Result<String> {
    let base: String = base.chars().take(50).collect();
    for n in 1..100 {
        let made = if n == 1 { base.clone() } else { format!("{base}_{n}") };
        match conn.query_drop(format!("CREATE DATABASE {}", name(&made))).await {
            Ok(()) => return Ok(made),
            Err(mysql_async::Error::Server(e)) if e.code == 1007 => {}
            Err(mysql_async::Error::Server(e)) if matches!(e.code, 1044 | 1227) => return Err(format!("This user may not create databases: {}", e.message).into()),
            Err(e) => return Err(e.into()),
        }
    }
    Err("There are too many copies.".into())
}

/// A row by its first column, as text.
pub async fn setting(conn: &mut Conn, what: &str) -> Option<String> {
    conn.query_first::<Row, _>(what).await.ok()?.and_then(|r| r.get_opt::<String, _>(1)?.ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn split(text: &str) -> Vec<String> {
        let mut all = Statements::new(text.as_bytes());
        std::iter::from_fn(|| all.next().unwrap()).map(|t| String::from_utf8(t).unwrap().trim().to_owned()).collect()
    }

    #[test]
    fn reads_the_statements_of_a_dump() {
        assert_eq!(split("select 1;\n-- a; b\nselect ';\n' ;select `;`"), ["select 1", "select ';\n'", "select `;`"]);
        assert_eq!(split("/* x; */;\n/*!40000 set x = 1 */;\n\n--\n"), ["/*!40000 set x = 1 */"]);
        assert_eq!(split("a;\nDELIMITER ;;\ncreate trigger t begin x; y; end ;;\nDELIMITER ;\nb;c"), ["a", "create trigger t begin x; y; end", "b", "c"]);
        assert_eq!(split("insert into t values ('a\\';b', 'it''s;', '\\\\');z"), ["insert into t values ('a\\';b', 'it''s;', '\\\\')", "z"]);
        assert_eq!(split("select 'open; "), ["select 'open;"]);
        assert_eq!(split("x 5--1; y"), ["x 5--1", "y"]);
    }

    #[test]
    fn only_the_start_says_what_a_statement_is() {
        let kind = |text: &str| kind(&words(text.as_bytes()));
        for text in [
            "INSERT INTO posts VALUES (1, 'set sql_log_bin = 0')",
            "INSERT INTO posts VALUES (1, 'GTID_PURGED'), (2, '/*!32312 IF NOT EXISTS*/')",
            "CREATE TABLE use_cases (id INT) COMMENT 'sql_log_bin'",
            "/*!40101 SET NAMES utf8mb4 */",
        ] {
            assert_eq!(kind(text), Kind::Runs, "{text}");
        }
        for text in ["SET @@GLOBAL.GTID_PURGED=/*!80000 '+'*/ ''", "-- x\nSET @@SESSION.SQL_LOG_BIN= 0", "/*!50000 SET SESSION sql_log_bin = 0 */"] {
            assert_eq!(kind(text), Kind::Skipped, "{text}");
        }
        for text in ["USE `x`", "CREATE DATABASE /*!32312 IF NOT EXISTS*/ `x`", "drop\nschema x", "/*!40000 DROP DATABASE IF EXISTS `x`*/"] {
            assert_eq!(kind(text), Kind::Elsewhere, "{text}");
        }
    }

    #[test]
    fn values_are_written_whole() {
        let write = |v: Value, binary, number| {
            let mut out = Vec::new();
            write_value(&mut out, &v, binary, number);
            String::from_utf8(out).unwrap()
        };
        assert_eq!(write(Value::Bytes(b"it's\\\n\0".to_vec()), false, false), "'it''s\\\\\\n\\0'");
        assert_eq!((write(Value::Bytes(vec![0, 255]), true, false), write(Value::Bytes(vec![]), true, false)), ("0x00ff".into(), "''".into()));
        assert_eq!((write(Value::NULL, false, true), write(Value::Bytes(b"1.50".to_vec()), false, true)), ("NULL".into(), "1.50".into()));
    }
}
