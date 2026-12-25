//! Reading and changing rows, and running queries.

use super::file::{How, change, guarded, has, look, one, q, told, whole};
use crate::db::{Failure, Result};
use regex::Regex;
use rusqlite::{
    Batch, Connection, Statement, fallible_iterator::FallibleIterator,
    hooks::{Action, AuthAction, AuthContext},
    params_from_iter,
    types::{Value as Sql, ValueRef},
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::{
    collections::BTreeMap,
    path::Path,
    sync::{Arc, LazyLock, Mutex},
    time::Instant,
};

/// Rows on a page.
const PAGE: usize = 100;
/// Rows that a query shows.
const MOST: usize = 1000;
/// Longer texts are cut, and cannot be changed here.
const LONG: usize = 64 * 1024;

fn number(n: f64) -> String {
    if n != 0.0 && n.is_finite() && !(1e-5..1e16).contains(&n.abs()) { format!("{n:e}") } else { n.to_string() }
}

/// A value as the grid takes it.
fn cell(value: ValueRef) -> Value {
    match value {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(n) => n.to_string().into(),
        ValueRef::Real(n) => number(n).into(),
        ValueRef::Text(t) if t.len() > LONG => json!({ "text": String::from_utf8_lossy(&t[..1000]), "size": t.len(), "binary": false }),
        ValueRef::Text(t) => String::from_utf8_lossy(t).into(),
        ValueRef::Blob(b) => {
            let hex: String = b.iter().take(32).map(|b| format!("{b:02x}")).collect();
            json!({ "text": format!("0x{hex}"), "size": b.len(), "binary": true })
        }
    }
}

/// The same in JSON, as someone would use it.
fn plain(value: ValueRef) -> Value {
    match value {
        ValueRef::Integer(n) => n.into(),
        ValueRef::Real(n) => serde_json::Number::from_f64(n).map_or_else(|| number(n).into(), Value::Number),
        ValueRef::Blob(_) => cell(value)["text"].clone(),
        value => cell(value),
    }
}

/// Part of a key, which has to come back as it was.
fn part(value: ValueRef) -> Value {
    match value {
        ValueRef::Blob(b) => json!({ "blob": b.iter().map(|b| format!("{b:02x}")).collect::<String>() }),
        ValueRef::Text(t) => String::from_utf8_lossy(t).into(),
        value => plain(value),
    }
}

fn unpart(value: &Value) -> Result<Sql> {
    Ok(match value {
        Value::Null => Sql::Null,
        Value::String(t) => Sql::Text(t.clone()),
        Value::Number(n) => n.as_i64().map(Sql::Integer).or(n.as_f64().map(Sql::Real)).ok_or("This key cannot be read.")?,
        value => {
            let hex = value["blob"].as_str().ok_or("This key cannot be read.")?;
            let byte = |i: usize| hex.get(i..i + 2).and_then(|h| u8::from_str_radix(h, 16).ok());
            Sql::Blob((0..hex.len()).step_by(2).map(byte).collect::<Option<_>>().ok_or("This key cannot be read.")?)
        }
    })
}

/// A value as SQL.
fn literal(value: ValueRef) -> String {
    match value {
        ValueRef::Null => "NULL".into(),
        ValueRef::Blob(b) => format!("x'{}'", b.iter().map(|b| format!("{b:02x}")).collect::<String>()),
        ValueRef::Text(t) => format!("'{}'", String::from_utf8_lossy(t).replace('\'', "''")),
        value => cell(value).as_str().unwrap_or_default().into(),
    }
}

/// What tells the rows of a table apart: its key, or the number that SQLite gives each.
fn keys(db: &Connection, table: &str) -> Result<Vec<String>> {
    let read = |sql: &str| -> rusqlite::Result<Vec<String>> { db.prepare(sql)?.query_map([table], |r| r.get(0))?.collect() };
    let own = read("SELECT name FROM pragma_table_info(?1) WHERE pk > 0 ORDER BY pk").map_err(told)?;
    if !own.is_empty() {
        return Ok(own.iter().map(|n| q(n)).collect());
    }
    let taken = read("SELECT lower(name) FROM pragma_table_info(?1)").map_err(told)?;
    let free = ["rowid", "_rowid_", "oid"].into_iter().find(|n| !taken.iter().any(|t| t == n));
    Ok(vec![free.ok_or("The rows of this table cannot be told apart.")?.into()])
}

fn by_key(keys: &[String]) -> String {
    keys.iter().map(|k| format!("{k} IS ?")).collect::<Vec<_>>().join(" AND ")
}

fn values_of(key: &str) -> Result<Vec<Sql>> {
    let all: Vec<Value> = serde_json::from_str(key).map_err(|_| "This key cannot be read.")?;
    all.iter().map(unpart).collect()
}

/// Whether a table can only be read: a view, or one that a module makes.
fn only_read(db: &Connection, table: &str) -> Result<bool> {
    db.query_row("SELECT count(*) FROM pragma_table_list WHERE schema = 'main' AND name = ?1 AND type = 'table'", [table], |r| r.get::<_, i64>(0)).map(|n| n == 0).map_err(told)
}

#[derive(Debug, Deserialize)]
pub struct Page {
    table: String,
    r#where: String,
    order: String,
    offset: usize,
}

/// The only statement of a text. More would be left out without a word.
fn prepare<'a>(db: &'a Connection, sql: &str) -> Result<Statement<'a>> {
    db.prepare(sql).map_err(|e| match e {
        rusqlite::Error::MultipleStatement => "A condition cannot have a semicolon.".into(),
        e => told(e),
    })
}

pub fn page(db: &Connection, page: &Page) -> Result<Value> {
    let begin = Instant::now();
    if !has(db, &page.table)? {
        return Err(format!("There is no table {}.", page.table).into());
    }
    let fixed = only_read(db, &page.table)?;
    let own = if fixed { vec![] } else { keys(db, &page.table)? };
    let newest = "SELECT count(*) = 1 AND max(upper(type)) = 'INTEGER' FROM pragma_table_info(?1) WHERE pk > 0";
    let order = if !page.order.trim().is_empty() {
        page.order.replace('`', "\"")
    } else if !fixed && db.query_row(newest, [&page.table], |r| r.get::<_, Option<bool>>(0)).map_err(told)? == Some(true) {
        format!("{} DESC", own[0])
    } else {
        String::new()
    };
    let filter = page.r#where.trim().trim_end_matches(';');
    let list = own.iter().cloned().chain(["*".into()]).collect::<Vec<_>>().join(", ");
    let mut body = format!("FROM {}", q(&page.table));
    if !filter.is_empty() {
        body += &format!("\nWHERE {filter}");
    }
    if !order.is_empty() {
        body += &format!("\nORDER BY {order}");
    }
    // On a line of its own, as the condition may end with a comment.
    let sql = format!("SELECT {list} {body}\nLIMIT {} OFFSET {}", PAGE + 1, page.offset);
    let (mut rows, mut more) = (Vec::new(), false);
    let mut read = prepare(db, &sql)?;
    let names: Vec<String> = read.column_names().skip(own.len()).map(|n| n.to_owned()).collect();
    let mut found = read.query([]).map_err(told)?;
    while let Some(row) = found.next().map_err(told)? {
        if rows.len() == PAGE {
            more = true;
            break;
        }
        let get = |i: usize| row.get_ref(i).map_err(told);
        let key = if fixed { json!([page.offset + rows.len()]) } else { (0..own.len()).map(|i| get(i).map(part)).collect::<Result<_>>()? };
        let mut values = Map::new();
        for (i, name) in names.iter().enumerate() {
            values.insert(name.clone(), cell(get(own.len() + i)?));
        }
        rows.push(json!({ "key": key.to_string(), "values": values }));
    }
    let took = begin.elapsed().as_millis();
    let plan = if filter.is_empty() { None } else { plan(db, &sql, &BTreeMap::new()).into_iter().next().map(|p| p.text) };
    Ok(json!({ "rows": rows, "more": more, "took": took, "plan": plan, "view": fixed, "sql": format!("SELECT *\n{}\nLIMIT {PAGE};", body) }))
}

#[derive(Debug, Deserialize)]
pub struct Change {
    key: String,
    cells: Vec<NewCell>,
}

#[derive(Debug, Deserialize)]
struct NewCell {
    column: String,
    value: Option<String>,
    /// As the grid had it.
    before: Value,
}

/// A typed text that is a number. One that would not come back as it is, as `08001`, `+34600` or one with too many digits,
/// is a text, and so are `nan` and `inf`.
fn as_number(text: &str) -> Option<Sql> {
    static NUMBER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^-?(?:0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$").unwrap());
    let parts = NUMBER.captures(text)?;
    if parts.get(1).or(parts.get(2)).is_none() {
        return text.parse().ok().map(Sql::Integer);
    }
    text.parse().ok().filter(|n: &f64| n.is_finite()).map(Sql::Real)
}

/// A text is what someone typed. SQLite turns it into what the column takes, unless the column takes anything: there it
/// is a number again if it was one.
fn typed(text: Option<&str>, was: ValueRef) -> Sql {
    let Some(text) = text else { return Sql::Null };
    match was {
        ValueRef::Integer(_) | ValueRef::Real(_) => as_number(text).unwrap_or_else(|| Sql::Text(text.into())),
        _ => Sql::Text(text.into()),
    }
}

/// All of them or none. A row that someone else changed since is told, not written over.
pub fn save(path: &Path, how: How, table: &str, changes: &[Change]) -> Result<()> {
    whole(&mut change(path, how)?, |db| {
        let own = by_key(&keys(db, table)?);
        for row in changes {
            for new in &row.cells {
                let key = values_of(&row.key)?;
                let name = || serde_json::from_str::<Vec<Value>>(&row.key).unwrap_or_default().iter().map(|v| v.as_str().map_or_else(|| v.to_string(), Into::into)).collect::<Vec<_>>().join(" / ");
                let sql = format!("SELECT {} FROM {} WHERE {own}", q(&new.column), q(table));
                let now: Option<Sql> = db.query_row(&sql, params_from_iter(&key), |r| r.get(0)).map(Some).or_else(|e| if e == rusqlite::Error::QueryReturnedNoRows { Ok(None) } else { Err(told(e)) })?;
                let Some(now) = now else { return Err(format!("{} of {table} is not there any more.", name()).into()) };
                if cell((&now).into()) != new.before {
                    return Err(format!("Another program changed {} of {table} {}. Discard this change to see its value.", new.column, name()).into());
                }
                let value = typed(new.value.as_deref(), (&now).into());
                let sql = format!("UPDATE {} SET {} = ? WHERE {own}", q(table), q(&new.column));
                db.execute(&sql, params_from_iter([value].into_iter().chain(key))).map_err(told)?;
            }
        }
        Ok(())
    })
}

pub type Cells = BTreeMap<String, Option<String>>;

fn put(db: &Connection, table: &str, cells: &Cells) -> rusqlite::Result<()> {
    let names = cells.keys().map(|n| q(n)).collect::<Vec<_>>().join(", ");
    let marks = vec!["?"; cells.len()].join(", ");
    let what = if cells.is_empty() { "DEFAULT VALUES".into() } else { format!("({names}) VALUES ({marks})") };
    db.prepare_cached(&format!("INSERT INTO {} {what}", q(table)))?.execute(params_from_iter(cells.values()))?;
    Ok(())
}

/// Answers the key of the new row.
pub fn insert(path: &Path, how: How, table: &str, cells: &Cells) -> Result<String> {
    whole(&mut change(path, how)?, |db| {
        let own = keys(db, table)?;
        put(db, table, cells).map_err(told)?;
        let no_number: bool = db.query_row("SELECT wr FROM pragma_table_list WHERE schema = 'main' AND name = ?1", [table], |r| r.get(0)).map_err(told)?;
        let read = |sql: &str, values: Vec<Sql>| {
            let key = db.query_row(sql, params_from_iter(values), |r| (0..own.len()).map(|i| r.get_ref(i).map(part)).collect::<rusqlite::Result<Vec<_>>>());
            key.map(|k| Value::from(k).to_string()).map_err(told)
        };
        if no_number {
            // Every column of its key was given.
            let key = own.iter().map(|k| cells.iter().find(|(n, _)| q(n) == *k).and_then(|(_, v)| v.clone()).map_or(Sql::Null, Sql::Text)).collect();
            return read(&format!("SELECT {} FROM {} WHERE {}", own.join(", "), q(table), by_key(&own)), key);
        }
        let number = db.last_insert_rowid();
        let by = keys_or_number(&own);
        read(&format!("SELECT {} FROM {} WHERE {by} = ?", own.join(", "), q(table)), vec![Sql::Integer(number)])
    })
}

/// The number of a row, by a name that the table does not use itself.
fn keys_or_number(own: &[String]) -> &str {
    own.iter().map(String::as_str).find(|k| matches!(*k, "_rowid_" | "oid")).unwrap_or("rowid")
}

/// Adds rows until there are enough. Those that do not fit, as a unique value that is there already, are left out.
pub fn insert_many(path: &Path, how: How, table: &str, rows: &[Cells], want: usize) -> Result<usize> {
    whole(&mut change(path, how)?, |db| {
        let (mut n, mut last) = (0, None);
        for cells in rows {
            if n == want {
                break;
            }
            match put(db, table, cells) {
                Ok(()) => n += 1,
                Err(e) => last = Some(e),
            }
        }
        match last {
            Some(e) if n == 0 => Err(told(e)),
            _ => Ok(n),
        }
    })
}

/// Deletes a row. With `only_try` it is taken back, and what would go along is told by table: rows deleted and changed.
pub fn delete(path: &Path, how: How, table: &str, key: &str, only_try: bool) -> Result<Value> {
    let mut db = change(path, how)?;
    let along: Arc<Mutex<BTreeMap<String, [usize; 2]>>> = Arc::default();
    let note = along.clone();
    let hear = move |action: Action, _: &str, table: &str, _: i64| {
        let mut all = note.lock().unwrap();
        let of = all.entry(table.to_owned()).or_default();
        match action {
            Action::SQLITE_DELETE => of[0] += 1,
            Action::SQLITE_UPDATE => of[1] += 1,
            _ => {}
        }
    };
    db.update_hook(Some(hear)).map_err(told)?;
    if !only_try {
        return whole(&mut db, |db| {
            let own = by_key(&keys(db, table)?);
            db.execute(&format!("DELETE FROM {} WHERE {own}", q(table)), params_from_iter(values_of(key)?)).map_err(told)?;
            Ok(Value::Null)
        });
    }
    // Closing it takes all of this back.
    db.execute_batch("BEGIN IMMEDIATE").map_err(told)?;
    let all = &db;
    // SQLite does not tell of changes in tables without numbers for their rows, so those are counted.
    let silent: Vec<String> = all.prepare("SELECT name FROM pragma_table_list WHERE schema = 'main' AND type = 'table' AND wr").and_then(|mut s| s.query_map([], |r| r.get(0))?.collect()).map_err(told)?;
    let counts = |db: &Connection| silent.iter().map(|t| one::<i64>(db, &format!("SELECT count(*) FROM {}", q(t)))).collect::<Result<Vec<_>>>();
    let before = counts(all)?;
    let own = by_key(&keys(all, table)?);
    let done = all.execute(&format!("DELETE FROM {} WHERE {own}", q(table)), params_from_iter(values_of(key)?));
    match done {
        Err(e) if e.sqlite_error_code() == Some(rusqlite::ErrorCode::ConstraintViolation) && e.to_string().contains("FOREIGN KEY") => return Ok(json!({ "stopped": true, "gone": {}, "changed": {} })),
        done => done.map_err(told)?,
    };
    let after = counts(all)?;
    let along = along.lock().unwrap();
    let mut gone: BTreeMap<_, _> = along.iter().map(|(t, n)| (t.clone(), n[0])).collect();
    for ((name, a), b) in silent.iter().zip(before).zip(after) {
        gone.insert(name.clone(), usize::try_from(a - b).unwrap_or(0));
    }
    if let Some(own) = gone.get_mut(table) {
        *own = own.saturating_sub(1);
    }
    gone.retain(|_, n| *n > 0);
    let changed: BTreeMap<_, _> = along.iter().filter(|(_, n)| n[1] > 0).map(|(t, n)| (t.clone(), n[1])).collect();
    Ok(json!({ "stopped": false, "gone": gone, "changed": changed }))
}

/// The key of some rows with what names them, to choose one.
pub fn names(db: &Connection, table: &str) -> Result<Value> {
    let info: Vec<(String, i64, String)> = db.prepare("SELECT name, pk, upper(type) FROM pragma_table_info(?1)").and_then(|mut s| s.query_map([table], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect()).map_err(told)?;
    let own: Vec<_> = info.iter().filter(|c| c.1 > 0).collect();
    let [(key, _, kind)] = own[..] else { return Ok(json!([])) };
    let label = ["name", "title", "email", "label"].iter().find_map(|n| info.iter().find(|c| c.0.eq_ignore_ascii_case(n)));
    let order = if kind == "INTEGER" { "DESC" } else { "" };
    let sql = format!("SELECT {}, {} FROM {} ORDER BY 1 {order} LIMIT 100", q(key), label.map_or("''".into(), |l| q(&l.0)), q(table));
    let text = |v: ValueRef| cell(v).as_str().unwrap_or_default().to_owned();
    let found: Vec<Value> = db.prepare(&sql).and_then(|mut s| s.query_map([], |r| Ok(json!({ "id": text(r.get_ref(0)?), "name": text(r.get_ref(1)?) })))?.collect()).map_err(told)?;
    Ok(found.into())
}

#[derive(Debug, Deserialize)]
pub struct Probe {
    id: String,
    table: String,
    /// In SQL. Without it, only the rows are counted.
    r#where: Option<String>,
    /// What to show of the rows that are found, in SQL.
    value: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Probed {
    rows: i64,
    found: i64,
    /// A few different values of them.
    values: Vec<String>,
    /// How to find a few of them again, in SQL.
    at: Vec<String>,
}

/// Counts what the card asks of the rows before it changes a table, or in a test.
pub fn probe(db: &Connection, asked: &[Probe]) -> Result<BTreeMap<String, Probed>> {
    let mut out = BTreeMap::new();
    for it in asked {
        let table = q(&it.table);
        let rows = one(db, &format!("SELECT count(*) FROM {table}"))?;
        let mut told = Probed { rows, found: 0, values: vec![], at: vec![] };
        if let Some(filter) = &it.r#where {
            // It may ask about a table that is new too: then no row fits yet.
            told.found = one(db, &format!("SELECT count(*) FROM {table} WHERE {filter}\n")).unwrap_or(rows);
            if told.found > 0 {
                let texts = |sql: String| -> rusqlite::Result<Vec<String>> { db.prepare(&sql)?.query_map([], |r| Ok(cell(r.get_ref(0)?).as_str().unwrap_or_default().to_owned()))?.collect() };
                if let Some(value) = &it.value {
                    told.values = texts(format!("SELECT DISTINCT {value} FROM {table} WHERE ({filter}\n) AND {value} IS NOT NULL LIMIT 3")).unwrap_or_default();
                }
                told.at = places(db, &it.table, &format!("{filter}\n"), 5).unwrap_or_default();
            }
        }
        out.insert(it.id.clone(), told);
    }
    Ok(out)
}

/// Conditions that each find one of the rows that another one finds.
pub fn places(db: &Connection, table: &str, filter: &str, most: usize) -> Result<Vec<String>> {
    let own = keys(db, table)?;
    let sql = format!("SELECT {} FROM {} WHERE {filter} LIMIT {most}", own.join(", "), q(table));
    let name = |k: &str| if k.trim_matches('"').chars().all(|c| c.is_ascii_alphanumeric() || c == '_') { k.trim_matches('"').to_owned() } else { k.to_owned() };
    let mut read = db.prepare(&sql).map_err(told)?;
    let found = read.query_map([], |r| {
        let parts = own.iter().enumerate().map(|(i, k)| Ok(format!("{} = {}", name(k), literal(r.get_ref(i)?)))).collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(parts.join(" AND "))
    });
    found.map_err(told)?.collect::<rusqlite::Result<_>>().map_err(told)
}

#[derive(Debug, Serialize)]
pub struct Step {
    depth: usize,
    pub text: String,
}

fn bind(read: &mut Statement, values: &BTreeMap<String, String>) -> rusqlite::Result<()> {
    for i in 1..=read.parameter_count() {
        let text = read.parameter_name(i).and_then(|name| values.get(name)).filter(|t| !t.is_empty());
        let value = text.map_or(Sql::Null, |t| as_number(t).unwrap_or_else(|| Sql::Text(t.clone())));
        read.raw_bind_parameter(i, value)?;
    }
    Ok(())
}

/// How SQLite goes about a statement. Nothing for one that it does not explain.
fn plan(db: &Connection, sql: &str, values: &BTreeMap<String, String>) -> Vec<Step> {
    let read = || -> rusqlite::Result<Vec<Step>> {
        let mut read = db.prepare(&format!("EXPLAIN QUERY PLAN {sql}"))?;
        bind(&mut read, values)?;
        let (mut depths, mut steps, mut rows) = (BTreeMap::new(), Vec::new(), read.raw_query());
        while let Some(row) = rows.next()? {
            let (id, parent, text): (i64, i64, String) = (row.get(0)?, row.get(1)?, row.get(3)?);
            let depth = depths.get(&parent).map_or(0, |d| d + 1);
            depths.insert(id, depth);
            steps.push(Step { depth, text });
        }
        Ok(steps)
    };
    read().unwrap_or_default()
}

/// Facts that `PRAGMA name(value)` tells without changing anything.
const TELLS: [&str; 9] = ["table_info", "table_xinfo", "table_list", "index_list", "index_info", "index_xinfo", "foreign_key_list", "integrity_check", "quick_check"];

/// Runs every statement of a text, all or none, and answers the rows of the last one. Without `write`, one that could
/// change something is not run: the card asks first.
pub fn run(db: &mut Connection, text: &str, values: &BTreeMap<String, String>, write: bool) -> Result<Value> {
    let begin = Instant::now();
    let used: Arc<Mutex<BTreeMap<String, &str>>> = Arc::default();
    let sets = Arc::new(Mutex::new(false));
    let (note, set) = (used.clone(), sets.clone());
    let hear = move |c: &AuthContext| {
        let (table, what) = match c.action {
            AuthAction::Read { table_name, .. } => (table_name, "read"),
            AuthAction::Insert { table_name } | AuthAction::Delete { table_name } | AuthAction::Update { table_name, .. } => (table_name, "changed"),
            AuthAction::Pragma { pragma_name, pragma_value: Some(_) } if !TELLS.iter().any(|t| t.eq_ignore_ascii_case(pragma_name)) => {
                *set.lock().unwrap() = true;
                return write;
            }
            _ => return true,
        };
        if !table.starts_with("sqlite_") && !table.is_empty() {
            let mut all = note.lock().unwrap();
            if what == "changed" || !all.contains_key(table) {
                all.insert(table.to_owned(), what);
            }
        }
        true
    };
    // Without `COMMIT` it is taken back when the database closes.
    db.execute_batch(if write { "BEGIN IMMEDIATE" } else { "BEGIN" }).map_err(told)?;
    let (mut rows, mut lines, mut names, mut more, mut changed, mut steps, mut count) = (None, vec![], vec![], false, 0, vec![], 0);
    let mut writes = false;
    guarded(db, hear, |all| {
        let mut batch = Batch::new(all, text);
        loop {
            let mut statement = match batch.next() {
                Ok(Some(s)) => s,
                Ok(None) => return Ok(()),
                Err(e) => return Err(e),
            };
            if !write && !statement.readonly() {
                writes = true;
                return Ok(());
            }
            count += 1;
            bind(&mut statement, values)?;
            let sql = statement.expanded_sql().unwrap_or_default();
            steps = plan(all, &sql, &BTreeMap::new());
            let own: Vec<String> = statement.column_names().map(|n| n.to_owned()).collect();
            let (mut cells, mut raw, before) = (vec![], vec![], all.total_changes());
            more = false;
            let mut found = statement.raw_query();
            while let Some(row) = found.next()? {
                if cells.len() == MOST {
                    more = true;
                    // A change with RETURNING is done with its first row; the rest of a read is not needed.
                    break;
                }
                let line = (0..own.len()).map(|i| row.get_ref(i)).collect::<rusqlite::Result<Vec<_>>>()?;
                cells.push(line.iter().map(|v| cell(*v)).collect::<Vec<_>>());
                raw.push(line.iter().map(|v| plain(*v)).collect::<Vec<_>>());
            }
            drop(found);
            changed += all.total_changes() - before;
            (rows, lines) = if own.is_empty() { (None, vec![]) } else { (Some(cells), raw) };
            names = own;
        }
    })
    .map_err(|e| if !write && *sets.lock().unwrap() { Failure::Writes } else { e })?;
    if writes {
        return Err(Failure::Writes);
    }
    if count == 0 {
        return Err("There is no statement to run.".into());
    }
    db.execute_batch("COMMIT").map_err(told)?;
    let is_number = |i: usize| lines.iter().any(|r| r[i].is_number()) && lines.iter().all(|r| r[i].is_number() || r[i].is_null());
    let head: Vec<_> = names.iter().enumerate().map(|(i, name)| json!({ "name": name, "number": is_number(i), "editable": false })).collect();
    // By hand, as a map would sort them, or lose one of two with the same name.
    let line = |row: &Vec<Value>| names.iter().zip(row).map(|(n, v)| format!("    {}: {v}", Value::from(n.as_str()))).collect::<Vec<_>>().join(",\n");
    let text = if lines.is_empty() { "[]".into() } else { format!("[\n{}\n]", lines.iter().map(|r| format!("  {{\n{}\n  }}", line(r))).collect::<Vec<_>>().join(",\n")) };
    let took = begin.elapsed().as_millis();
    let rows = rows.map(|rows| json!({ "columns": head, "rows": rows, "keys": [], "more": more, "affected": null, "took": took, "fixed": null }));
    let used = used.lock().unwrap().clone();
    Ok(json!({ "rows": rows, "json": text, "changed": changed, "took": took, "plan": steps, "used": used }))
}

/// Opens a database to run something, to change it or not.
pub fn open(path: &Path, how: How, write: bool) -> Result<Connection> {
    if write { change(path, how) } else { look(path, how) }
}
