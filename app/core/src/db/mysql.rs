//! MySQL 8, and MariaDB as far as it is the same.

use super::{
    Boxed, Cell, Change, Column, Driver, Failure, ForeignKey, Head, Index, Lane, Object, Page, Result, Rows, Schema, Table, Whole, sql,
    export::{self, Field, Format},
    store::{Connection, Secret, Tls},
};
use mysql_async::{Conn, Opts, OptsBuilder, SslOpts, Value, consts::ColumnType, prelude::Queryable};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU32, Ordering},
    },
    time::{Duration, Instant},
};
use tokio::sync::{Mutex as Lock, MutexGuard, Notify};

/// Rows of a page of a table, and of the result of a query.
const PAGE: usize = 200;
const RESULT: usize = 1000;
/// Characters of a value that the grid gets, and bytes of them that are kept or read when it is opened.
const SHOWN: usize = 300;
const WHOLE: usize = 5_000_000;
/// Bytes of a query's result that are kept. The rest is not read.
const KEPT: usize = 64_000_000;
const WAIT: Duration = Duration::from_secs(20);
const BINARY: u16 = 63;
/// Bytes that go to the clipboard at once, at most.
const EXPORT: usize = 64 << 20;
const SYSTEM: [&str; 4] = ["information_schema", "mysql", "performance_schema", "sys"];
/// Columns that completion knows, of a database with more than anyone would type.
const NAMES: usize = 50_000;

impl From<mysql_async::Error> for Failure {
    fn from(e: mysql_async::Error) -> Self {
        match e {
            mysql_async::Error::Server(e) => match e.code {
                // ER_QUERY_INTERRUPTED, ER_CANT_EXECUTE_IN_READ_ONLY_TRANSACTION
                1317 => Failure::Cancelled,
                1792 => Failure::Writes,
                code => format!("{} ({code})", e.message).into(),
            },
            e => {
                // Each layer only adds "Input/output error" or the like to the one below.
                let mut cause: &(dyn std::error::Error + 'static) = &e;
                while let Some(next) = cause.source() {
                    cause = next;
                }
                let ended = cause.downcast_ref::<std::io::Error>().is_some_and(|e| e.kind() == std::io::ErrorKind::UnexpectedEof);
                Failure::Lost { message: if ended { "The server closed the connection.".into() } else { cause.to_string() } }
            }
        }
    }
}

fn lost(message: &str) -> Failure {
    Failure::Lost { message: message.into() }
}

fn name(text: &str) -> String {
    format!("`{}`", text.replace('`', "``"))
}

/// A connection that does one thing at a time, and can be told to stop.
struct Line {
    conn: Lock<Option<Conn>>,
    id: AtomicU32,
    busy: AtomicBool,
    abort: Notify,
}

impl Line {
    fn new(conn: Conn) -> Self {
        Self { id: conn.id().into(), conn: Lock::new(Some(conn)), busy: false.into(), abort: Notify::new() }
    }

    async fn take(&self) -> MutexGuard<'_, Option<Conn>> {
        let guard = self.conn.lock().await;
        self.busy.store(true, Ordering::SeqCst);
        guard
    }

    fn done<T>(&self, mut guard: MutexGuard<'_, Option<Conn>>, result: Result<T>) -> Result<T> {
        self.busy.store(false, Ordering::SeqCst);
        if matches!(result, Err(Failure::Lost { .. })) {
            *guard = None;
        }
        result
    }
}

/// Runs `$work` with the connection of a line as `$conn`. One that failed for good is not used again.
macro_rules! with {
    ($line:expr, |$conn:ident| $work:expr) => {{
        let line = &$line;
        let mut guard = line.take().await;
        let result = match guard.as_mut() {
            None => Err($crate::db::mysql::lost("The connection was lost.")),
            Some($conn) => tokio::select! {
                result = $work => result,
                _ = line.abort.notified() => Err($crate::db::mysql::lost("The server did not answer, so the connection was closed.")),
            },
        };
        line.done(guard, result)
    }};
}

pub(self) use with;

// The databases of the panel, with their tables, migrations and backups. After the macro, which they use.
mod answer;
mod dump;
mod find;
mod migrations;
mod place;
pub use place::env_is_private;
mod rows;
mod server;
pub mod studio;
mod tables;
#[cfg(test)]
mod studio_tests;

/// The rows behind a grid, to open a value that it shows cut.
struct Kept {
    rows: Vec<Vec<Value>>,
    binary: Vec<bool>,
    /// For a table: its page and columns.
    table: Option<(Page, Vec<Column>)>,
    /// Which columns find a row again, when its rows can be changed.
    key: Vec<usize>,
    names: Vec<String>,
    numbers: Vec<bool>,
    /// The one table that all columns come from.
    from: Option<String>,
}

/// A row as it was when someone started to change it.
struct Held {
    page: Page,
    columns: Vec<Column>,
    binary: Vec<bool>,
    key: Vec<usize>,
    /// As `select` gives them, with the sizes at the end.
    values: Vec<Value>,
}

pub struct MySql {
    opts: Opts,
    browse: Line,
    query: Line,
    kept: Mutex<HashMap<String, Kept>>,
    /// By the name of the page, then by what tells the row apart.
    held: Mutex<HashMap<String, HashMap<String, Arc<Held>>>>,
    /// The database the query connection is in.
    current: Lock<String>,
}

async fn dial(opts: &Opts) -> Result<Conn> {
    match tokio::time::timeout(WAIT, Conn::new(opts.clone())).await {
        Ok(conn) => conn.map_err(|e| match e {
            // ER_ACCESS_DENIED_ERROR
            mysql_async::Error::Server(e) if e.code == 1045 => Failure::Password { secret: Secret::Database, message: e.message },
            e => match Failure::from(e) {
                Failure::Lost { message } => message.into(),
                other => other,
            },
        }),
        Err(_) => Err("The server took too long to answer.".into()),
    }
}

fn options(c: &Connection, password: Option<String>, tunnel: Option<u16>) -> Opts {
    let tls = (c.tls != Tls::Off).then(|| {
        let open = c.tls == Tls::On;
        let tls = SslOpts::default().with_danger_accept_invalid_certs(open).with_danger_skip_domain_validation(open);
        let tls = match c.ca.as_str() {
            "" => tls,
            ca => tls.with_root_certs(vec![PathBuf::from(ca).into()]),
        };
        // Through a tunnel the address is this computer's, but the certificate is the server's.
        tls.with_danger_tls_hostname_override(tunnel.map(|_| c.host.clone()))
    });
    OptsBuilder::default()
        .ip_or_hostname(if tunnel.is_some() { "127.0.0.1".into() } else { c.host.clone() })
        .tcp_port(tunnel.unwrap_or(c.port))
        .user(Some(c.user.clone()))
        .pass(password)
        .db_name(Some(c.database.clone()).filter(|d| !d.is_empty()))
        // Else it would move to the server's socket file, past the tunnel.
        .prefer_socket(false)
        .tcp_keepalive(Some(Duration::from_secs(30)))
        .ssl_opts(tls)
        // The server itself refuses to change anything.
        .init(vec!["SET SESSION TRANSACTION READ ONLY"])
        .into()
}

/// The start of a value, as text.
fn show(value: &Value, binary: bool, size: Option<u64>) -> Cell {
    let Value::Bytes(bytes) = value else {
        return match value {
            Value::NULL => Cell::Null,
            // Only rows of prepared statements have these, and none is shown.
            other => Cell::Text(other.as_sql(false)),
        };
    };
    let size = size.unwrap_or(bytes.len() as u64);
    if binary {
        return Cell::Part { text: hex(&bytes[..bytes.len().min(SHOWN / 4)]), size, binary };
    }
    // No more than this many characters can be shown, and each takes four bytes at most.
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(SHOWN * 4)]);
    let text: String = head.chars().take(SHOWN).collect();
    if text.len() as u64 >= size { Cell::Text(text) } else { Cell::Part { text, size, binary } }
}

fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write;
    bytes.iter().fold("0x".into(), |mut text, b| {
        let _ = write!(text, "{b:02x}");
        text
    })
}

fn is_binary(column: &mysql_async::Column) -> bool {
    use ColumnType::*;
    match column.column_type() {
        MYSQL_TYPE_BIT | MYSQL_TYPE_GEOMETRY => true,
        MYSQL_TYPE_STRING | MYSQL_TYPE_VAR_STRING | MYSQL_TYPE_VARCHAR | MYSQL_TYPE_BLOB | MYSQL_TYPE_TINY_BLOB
        | MYSQL_TYPE_MEDIUM_BLOB | MYSQL_TYPE_LONG_BLOB => column.character_set() == BINARY,
        _ => false,
    }
}

fn head(column: &mysql_async::Column) -> Head {
    use ColumnType::*;
    let number = matches!(
        column.column_type(),
        MYSQL_TYPE_TINY | MYSQL_TYPE_SHORT | MYSQL_TYPE_LONG | MYSQL_TYPE_LONGLONG | MYSQL_TYPE_INT24 | MYSQL_TYPE_FLOAT
            | MYSQL_TYPE_DOUBLE | MYSQL_TYPE_DECIMAL | MYSQL_TYPE_NEWDECIMAL | MYSQL_TYPE_YEAR
    );
    Head { name: column.name_str().into_owned(), number, editable: false }
}

/// The type without its length: `varchar(80)` is `varchar`.
fn base(kind: &str) -> &str {
    kind.split(['(', ' ']).next().unwrap_or_default()
}

/// Types whose values can be long, so the server cuts them.
fn is_long(kind: &str) -> bool {
    let base = base(kind);
    base.ends_with("text") || base.ends_with("blob") || base == "json" || base == "vector"
}

fn is_shape(kind: &str) -> bool {
    let shapes = ["geometry", "point", "linestring", "polygon", "multipoint", "multilinestring", "multipolygon", "geometrycollection", "geomcollection"];
    shapes.contains(&base(kind))
}

/// The query for a page. After the columns come the sizes of the long ones, in order.
fn select(page: &Page, columns: &[Column]) -> Result<String> {
    if sql::statements(&page.filter).len() > 1 {
        return Err("A filter is one condition.".into());
    }
    let mut text = format!("SELECT {} FROM {}", list(columns), source(page));
    if let Some(order) = ordering(page, columns)? {
        text += &format!(" ORDER BY {order}");
    }
    Ok(format!("{text} LIMIT {} OFFSET {}", PAGE + 1, page.offset))
}

fn list(columns: &[Column]) -> String {
    let mut list: Vec<String> = columns
        .iter()
        .map(|c| {
            let name = name(&c.name);
            if is_shape(&c.kind) {
                format!("ST_AsText({name}) AS {name}")
            } else if is_long(&c.kind) {
                format!("LEFT({name}, {SHOWN}) AS {name}")
            } else {
                name
            }
        })
        .collect();
    list.extend(columns.iter().filter(|c| is_long(&c.kind)).map(|c| format!("OCTET_LENGTH({})", name(&c.name))));
    list.join(", ")
}

/// The table with its filter, on lines of its own: it may end in a comment.
fn source(page: &Page) -> String {
    let table = format!("{}.{}", name(&page.schema), name(&page.table));
    if page.filter.trim().is_empty() { table } else { format!("{table} WHERE (\n{}\n)", page.filter) }
}

/// The columns and directions of an order that is only names. `None` for anything else, as a call.
fn plain(order: &str) -> Option<Vec<(String, bool)>> {
    let mut all = Vec::new();
    for part in order.split(',') {
        let part = part.trim();
        let (column, way) = match part.strip_prefix('`') {
            Some(rest) => rest.split_once('`')?,
            None => part.split_once(char::is_whitespace).unwrap_or((part, "")),
        };
        if column.is_empty() || !column.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '$' || (c == ' ' && part.starts_with('`'))) {
            return None;
        }
        let descending = match way.trim().to_lowercase().as_str() {
            "" | "asc" => false,
            "desc" => true,
            _ => return None,
        };
        all.push((column.to_owned(), descending));
    }
    Some(all)
}

/// The primary key always takes part, or rows could move between pages.
fn ordering(page: &Page, columns: &[Column]) -> Result<Option<String>> {
    let order = page.order.trim();
    if sql::statements(order).len() > 1 {
        return Err("An order is a list of columns, as id desc.".into());
    }
    let named = plain(order).unwrap_or_default();
    let way = if named.last().is_some_and(|(_, descending)| *descending) { " DESC" } else { "" };
    let keys = columns.iter().filter(|c| c.key && !named.iter().any(|(n, _)| n.eq_ignore_ascii_case(&c.name)));
    let keys: Vec<_> = keys.map(|c| format!("{}{way}", name(&c.name))).collect();
    Ok(match (order.is_empty(), keys.is_empty()) {
        (true, true) => None,
        (true, false) => Some(keys.join(", ")),
        // On lines of its own: it may end in a comment.
        (false, true) => Some(format!("{order}\n")),
        (false, false) => Some(format!("{order}\n, {}", keys.join(", "))),
    })
}

fn is_generated(column: &Column) -> bool {
    // `DEFAULT_GENERATED` only says that the default is an expression.
    column.extra.to_uppercase().split(' ').any(|w| w == "GENERATED")
}

/// The columns that tell a row apart, or why none do.
async fn identity(conn: &mut Conn, page: &Page, columns: &[Column]) -> Result<std::result::Result<Vec<usize>, &'static str>> {
    // A long one may be cut, and then it is not the value to look for.
    let exact = |key: &[usize]| !key.is_empty() && key.iter().all(|i| !is_long(&columns[*i].kind) && !is_shape(&columns[*i].kind));
    let primary: Vec<usize> = (0..columns.len()).filter(|i| columns[*i].key).collect();
    if exact(&primary) {
        return Ok(Ok(primary));
    }
    let found: Vec<(String, Option<String>)> = conn
        .exec(
            "SELECT INDEX_NAME, COLUMN_NAME FROM information_schema.STATISTICS \
             WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND NON_UNIQUE = 0 ORDER BY INDEX_NAME, SEQ_IN_INDEX",
            (&page.schema, &page.table),
        )
        .await?;
    let indexes = grouped(
        found,
        |index: &(String, Vec<Option<String>>), row| index.0 == row.0,
        |row| (row.0.clone(), Vec::new()),
        |index, row| index.1.push(row.1),
    );
    let places = |names: Vec<Option<String>>| -> Option<Vec<usize>> {
        // Many rows can have `NULL` in a unique index.
        names.into_iter().map(|name| columns.iter().position(|c| Some(&c.name) == name.as_ref() && !c.nullable)).collect()
    };
    if let Some(key) = indexes.into_iter().filter_map(|(_, names)| places(names)).find(|key| exact(key)) {
        return Ok(Ok(key));
    }
    let kind: Option<String> = conn
        .exec_first("SELECT TABLE_TYPE FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?", (&page.schema, &page.table))
        .await?;
    Ok(Err(if kind.is_some_and(|k| k.contains("VIEW")) {
        "The rows of a view cannot be changed here."
    } else {
        "Rows can only be changed in a table with a primary or unique key."
    }))
}

/// A value inside a statement. In hexadecimal, so nothing in it needs escaping whatever the server's mode.
fn literal(value: &Value, binary: bool) -> String {
    let Value::Bytes(bytes) = value else { return value.as_sql(false) };
    let number = |b: &u8| b.is_ascii_digit() || b"+-.eE".contains(b);
    if !binary && bytes.first().is_some_and(|b| b.is_ascii_digit() || *b == b'-') && bytes.iter().all(number) && std::str::from_utf8(bytes).is_ok_and(|t| t.parse::<f64>().is_ok()) {
        // Kept as text when it may be one: an index on text is not used for a number.
        return format!("'{}'", String::from_utf8_lossy(bytes));
    }
    let hex = &hex(bytes)[2..];
    if binary { format!("x'{hex}'") } else { format!("_utf8mb4 x'{hex}'") }
}

/// What tells a row apart from the others of its table.
fn apart(values: &[Value], key: &[usize], binary: &[bool]) -> String {
    key.iter().map(|i| literal(&values[*i], binary[*i])).collect::<Vec<_>>().join(",")
}

/// Changes all rows in one transaction, or none. The connection is in a read only session, which this leaves for a moment.
async fn send(conn: &mut Conn, rows: &[(&Change, Arc<Held>)]) -> Result<()> {
    // Else a server may cut a value that does not fit, and only warn.
    conn.query_drop("SET SESSION sql_mode = CONCAT_WS(',', NULLIF(@@sql_mode, ''), 'STRICT_ALL_TABLES')").await?;
    conn.query_drop("START TRANSACTION READ WRITE").await?;
    let mut result = Ok(());
    for (change, held) in rows {
        result = update(conn, change, held).await;
        if result.is_err() {
            break;
        }
    }
    let Err(e) = result else {
        return conn.query_drop("COMMIT").await.map_err(|e| match Failure::from(e) {
            Failure::Lost { message } => lost(&format!("{message} It is not known whether the changes were saved: look at the rows.")),
            e => e,
        });
    };
    if !matches!(e, Failure::Lost { .. }) {
        conn.query_drop("ROLLBACK").await.map_err(|e| lost(&e.to_string()))?;
    }
    Err(match e {
        Failure::Message { message } => format!("{message} Nothing was saved.").into(),
        Failure::Writes => "The server is read only.".into(),
        e => e,
    })
}

async fn update(conn: &mut Conn, change: &Change, held: &Held) -> Result<()> {
    let table = format!("{}.{}", name(&held.page.schema), name(&held.page.table));
    let test: Vec<_> = held.key.iter().map(|i| format!("{} = {}", name(&held.columns[*i].name), literal(&held.values[*i], held.binary[*i]))).collect();
    let test = test.join(" AND ");
    let row = || {
        let of = |i: &usize| match show(&held.values[*i], held.binary[*i], None) {
            Cell::Text(text) | Cell::Part { text, .. } => format!("{} {text}", held.columns[*i].name),
            Cell::Null => String::new(),
        };
        held.key.iter().map(of).collect::<Vec<_>>().join(", ")
    };
    let mut whole = Vec::new();
    let mut sets = Vec::new();
    let mut values = Vec::new();
    for cell in &change.cells {
        let column = held.columns.iter().find(|c| c.name == cell.column).ok_or_else(|| format!("There is no column {}.", cell.column))?;
        if is_long(&column.kind) {
            whole.push((column, cell.before.as_deref()));
        }
        sets.push(format!("{} = ?", name(&column.name)));
        values.push(cell.value.as_ref().map_or(Value::NULL, |text| Value::Bytes(text.clone().into_bytes())));
    }
    if sets.is_empty() {
        return Ok(());
    }
    // Locked until the end, and read as the grid reads, to compare the same.
    let extra: String = whole.iter().map(|(c, _)| format!(", {}", name(&c.name))).collect();
    let now: Vec<mysql_async::Row> = conn.query(format!("SELECT {}{extra} FROM {table} WHERE {test} FOR UPDATE", list(&held.columns))).await?;
    let [now] = &now[..] else {
        return Err(format!("The row {} is no longer there.", row()).into());
    };
    let now: Vec<_> = (0..now.len()).map(|i| now.as_ref(i).cloned().unwrap_or(Value::NULL)).collect();
    let (seen, now) = now.split_at(held.values.len());
    // Where the grid had only the start, what the user saw whole is what counts.
    let same = |((_, before), now): (&(&Column, Option<&str>), &Value)| match (before, now) {
        (Some(before), Value::Bytes(bytes)) => String::from_utf8_lossy(bytes) == *before,
        (Some(_), _) => false,
        (None, _) => true,
    };
    if seen != held.values || !whole.iter().zip(now).all(same) {
        return Err(format!("Someone else changed the row {} in the meantime.", row()).into());
    }
    conn.exec_drop(format!("UPDATE {table} SET {} WHERE {test}", sets.join(", ")), values).await.map_err(|e| match Failure::from(e) {
        Failure::Message { message } => format!("{message}, in the row {}.", row()).into(),
        e => e,
    })
}

async fn columns(conn: &mut Conn, schema: &str, table: &str) -> Result<Vec<Column>> {
    type Found = (String, String, String, Option<String>, String, String, String);
    let found: Vec<Found> = conn
        .exec(
            "SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY, EXTRA, COLUMN_COMMENT \
             FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION",
            (schema, table),
        )
        .await?;
    if found.is_empty() {
        return Err(format!("{schema}.{table} does not exist, or you may not see it.").into());
    }
    Ok(found
        .into_iter()
        .map(|(name, kind, nullable, default, key, extra, comment)| Column {
            name,
            kind,
            nullable: nullable == "YES",
            default,
            key: key == "PRI",
            extra,
            comment,
        })
        .collect())
}

/// Puts the rows of one index or key together: they come one per column, in order.
fn grouped<T, R>(rows: Vec<R>, same: impl Fn(&T, &R) -> bool, start: impl Fn(&R) -> T, add: impl Fn(&mut T, R)) -> Vec<T> {
    let mut all: Vec<T> = Vec::new();
    for row in rows {
        if !all.last().is_some_and(|last| same(last, &row)) {
            all.push(start(&row));
        }
        if let Some(last) = all.last_mut() {
            add(last, row);
        }
    }
    all
}

async fn describe(conn: &mut Conn, schema: &str, table: &str) -> Result<Table> {
    let columns = columns(conn, schema, table).await?;
    let indexes: Vec<(String, u8, Option<String>, String)> = conn
        .exec(
            "SELECT INDEX_NAME, NON_UNIQUE, COLUMN_NAME, INDEX_TYPE FROM information_schema.STATISTICS \
             WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY INDEX_NAME <> 'PRIMARY', INDEX_NAME, SEQ_IN_INDEX",
            (schema, table),
        )
        .await?;
    type Key = (String, String, String, String, String, String, String);
    let keys: Vec<Key> = conn
        .exec(
            "SELECT k.CONSTRAINT_NAME, k.COLUMN_NAME, k.REFERENCED_TABLE_SCHEMA, k.REFERENCED_TABLE_NAME, \
             k.REFERENCED_COLUMN_NAME, r.UPDATE_RULE, r.DELETE_RULE FROM information_schema.KEY_COLUMN_USAGE k \
             JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA \
             AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND r.TABLE_NAME = k.TABLE_NAME \
             WHERE k.TABLE_SCHEMA = ? AND k.TABLE_NAME = ? AND k.REFERENCED_TABLE_NAME IS NOT NULL \
             ORDER BY k.CONSTRAINT_NAME, k.ORDINAL_POSITION",
            (schema, table),
        )
        .await?;
    // It takes a right that reading the table does not.
    let shown: std::result::Result<Option<mysql_async::Row>, _> =
        conn.query_first(format!("SHOW CREATE TABLE {}.{}", name(schema), name(table))).await;
    let create = match shown.map_err(Failure::from) {
        Ok(row) => row.and_then(|r| r.get::<String, _>(1)).unwrap_or_default(),
        Err(Failure::Message { message }) => format!("-- {message}"),
        Err(other) => return Err(other),
    };
    Ok(Table {
        columns,
        indexes: grouped(
            indexes,
            |index: &Index, row| index.name == row.0,
            |row| Index { name: row.0.clone(), unique: row.1 == 0, kind: row.3.clone(), columns: vec![] },
            |index, row| index.columns.push(row.2.unwrap_or_else(|| "(expression)".into())),
        ),
        foreign_keys: grouped(
            keys,
            |key: &ForeignKey, row| key.name == row.0,
            |row| ForeignKey {
                name: row.0.clone(),
                columns: vec![],
                schema: row.2.clone(),
                table: row.3.clone(),
                references: vec![],
                on_update: row.5.clone(),
                on_delete: row.6.clone(),
            },
            |key, row| {
                key.columns.push(row.1);
                key.references.push(row.4);
            },
        ),
        create,
    })
}

async fn read_page(conn: &mut Conn, page: &Page) -> Result<(Rows, Kept)> {
    let columns = columns(conn, &page.schema, &page.table).await?;
    let key = identity(conn, page, &columns).await?;
    let text = select(page, &columns)?;
    let start = Instant::now();
    let result = conn.query_iter(text).await?;
    let mut heads: Vec<_> = result.columns_ref().iter().take(columns.len()).map(head).collect();
    let binary: Vec<_> = result.columns_ref().iter().take(columns.len()).map(is_binary).collect();
    for ((head, column), binary) in heads.iter_mut().zip(&columns).zip(&binary) {
        head.editable = !binary && !is_shape(&column.kind) && !is_generated(column);
    }
    let (names, numbers) = heads.iter().map(|h| (h.name.clone(), h.number)).unzip();
    let rows: Vec<mysql_async::Row> = result.collect_and_drop().await?;
    let more = rows.len() > PAGE;
    let rows: Vec<Vec<Value>> = rows.into_iter().take(PAGE).map(mysql_async::Row::unwrap).collect();
    let shown = rows
        .iter()
        .map(|row| {
            let (values, sizes) = row.split_at(columns.len());
            let mut sizes = sizes.iter();
            let size = |c: &Column, sizes: &mut std::slice::Iter<Value>| {
                let Value::Bytes(text) = sizes.next().filter(|_| is_long(&c.kind))? else { return None };
                std::str::from_utf8(text).ok()?.parse().ok()
            };
            values
                .iter()
                .zip(&columns)
                .zip(&binary)
                .map(|((value, column), binary)| {
                    let size = if is_long(&column.kind) { size(column, &mut sizes) } else { None };
                    show(value, *binary, size)
                })
                .collect()
        })
        .collect();
    let took = start.elapsed().as_millis() as u64;
    let (key, fixed) = match key {
        Ok(key) => (key, None),
        Err(why) => (Vec::new(), Some(why.to_owned())),
    };
    let keys = if key.is_empty() { Vec::new() } else { rows.iter().map(|row| apart(row, &key, &binary)).collect() };
    Ok((
        Rows { columns: heads, rows: shown, more, affected: None, took, keys, fixed },
        Kept { rows, binary, table: Some((page.clone(), columns)), key, names, numbers, from: Some(page.table.clone()) },
    ))
}

impl MySql {
    pub async fn open(connection: &Connection, password: Option<String>, tunnel: Option<u16>) -> Result<Self> {
        let mut opts = options(connection, password, tunnel);
        let mut current = connection.database.clone();
        let browse = match dial(&opts).await {
            // Its database is not there yet, or went. The others are.
            Err(Failure::Message { message }) if message.ends_with("(1049)") => {
                opts = OptsBuilder::from_opts(opts).db_name(None::<String>).into();
                current.clear();
                dial(&opts).await?
            }
            other => other?,
        };
        let query = dial(&opts).await?;
        Ok(Self {
            opts,
            browse: Line::new(browse),
            query: Line::new(query),
            kept: Mutex::default(),
            held: Mutex::default(),
            current: Lock::new(current),
        })
    }

    fn line(&self, lane: Lane) -> &Line {
        match lane {
            Lane::Browse => &self.browse,
            Lane::Query => &self.query,
        }
    }

    /// Stops what a connection is doing, from another one. The connection itself stays.
    async fn kill(&self, id: u32) -> Result<()> {
        let mut conn = dial(&self.opts).await?;
        conn.query_drop(format!("KILL QUERY {id}")).await?;
        Ok(conn.disconnect().await?)
    }

    async fn run(&self, conn: &mut Conn, schema: &str, text: &str, write: bool) -> Result<(Rows, Kept)> {
        let mut current = self.current.lock().await;
        if !schema.is_empty() && *current != schema {
            conn.query_drop(format!("USE {}", name(schema))).await?;
            *current = schema.into();
        }
        drop(current);
        if !write {
            return self.read(conn, text).await;
        }
        conn.query_drop("SET SESSION TRANSACTION READ WRITE").await?;
        let result = self.read(conn, text).await;
        // Whatever happened. If this fails the connection must not be used again.
        match conn.query_drop("SET SESSION TRANSACTION READ ONLY").await {
            Ok(()) => result,
            Err(e) => Err(lost(&e.to_string())),
        }
    }

    async fn read(&self, conn: &mut Conn, text: &str) -> Result<(Rows, Kept)> {
        let id = conn.id();
        let start = Instant::now();
        let mut result = conn.query_iter(text).await?;
        let heads: Vec<_> = result.columns_ref().iter().map(head).collect();
        let binary: Vec<_> = result.columns_ref().iter().map(is_binary).collect();
        let (names, numbers) = heads.iter().map(|h| (h.name.clone(), h.number)).unzip();
        let from = single(result.columns_ref());
        let mut rows = Vec::new();
        let mut shown = Vec::new();
        let mut bytes = 0;
        let mut more = false;
        while !heads.is_empty()
            && let Some(row) = result.next().await?
        {
            if rows.len() == RESULT || bytes > KEPT {
                more = true;
                break;
            }
            let mut row = row.unwrap();
            shown.push(row.iter().zip(&binary).map(|(value, binary)| show(value, *binary, None)).collect());
            for value in &mut row {
                if let Value::Bytes(text) = value {
                    text.truncate(WHOLE);
                    bytes += text.len();
                }
            }
            rows.push(row);
        }
        let affected = heads.is_empty().then(|| result.affected_rows());
        let took = start.elapsed().as_millis() as u64;
        if more {
            // Without this the rest, maybe millions of rows, would still come.
            self.kill(id).await?;
            match result.drop_result().await {
                Ok(()) | Err(mysql_async::Error::Server(_)) => {}
                Err(e) => return Err(e.into()),
            }
        } else {
            result.drop_result().await?;
        }
        Ok((
            Rows { columns: heads, rows: shown, more, affected, took, ..Rows::default() },
            Kept { rows, binary, table: None, key: Vec::new(), names, numbers, from },
        ))
    }

    fn keep(&self, key: &str, (rows, kept): (Rows, Kept)) -> Rows {
        self.kept.lock().unwrap().insert(key.into(), kept);
        rows
    }

    /// What finds a cut value again: the query for it, with the values it needs.
    fn find(&self, key: &str, row: usize, column: usize) -> Result<std::result::Result<Whole, (String, Vec<Value>)>> {
        let gone = || Failure::from("These rows are no longer there. Reload them.");
        let all = self.kept.lock().unwrap();
        let kept = all.get(key).ok_or_else(gone)?;
        let values = kept.rows.get(row).ok_or_else(gone)?;
        let value = values.get(column).ok_or_else(gone)?;
        let binary = kept.binary.get(column).copied().unwrap_or_default();
        let Some((page, columns)) = &kept.table else {
            return Ok(Ok(whole(value, binary, None)));
        };
        let wanted = columns.get(column).ok_or_else(gone)?;
        if !is_long(&wanted.kind) {
            return Ok(Ok(whole(value, binary, None)));
        }
        let field = name(&wanted.name);
        let head = format!("SELECT LEFT({field}, {WHOLE}), OCTET_LENGTH({field}) FROM");
        let keys: Vec<_> = columns.iter().zip(values).filter(|(c, _)| c.key).collect();
        if keys.is_empty() {
            // The best there is: the same place in the same order.
            let order = ordering(page, columns)?.map(|o| format!(" ORDER BY {o}")).unwrap_or_default();
            let at = page.offset + row as u64;
            return Ok(Err((format!("{head} {}{order} LIMIT 1 OFFSET {at}", source(page)), vec![])));
        }
        let test: Vec<_> = keys.iter().map(|(c, _)| format!("{} = ?", name(&c.name))).collect();
        let text = format!("{head} {}.{} WHERE {}", name(&page.schema), name(&page.table), test.join(" AND "));
        Ok(Err((text, keys.into_iter().map(|(_, v)| v.clone()).collect())))
    }
}

/// Rows to export, apart from what is kept, which the next read changes.
struct Taken {
    names: Vec<String>,
    from: Option<String>,
    /// Columns that the server fills in by itself.
    fixed: Vec<bool>,
    rows: Vec<TakenRow>,
    table: Option<(Page, Vec<Column>)>,
    binary: Vec<bool>,
    key: Vec<usize>,
}

struct TakenRow {
    place: usize,
    /// What tells it apart, as a condition too.
    key: Option<(String, String)>,
    fields: Vec<Field>,
    /// Columns of which only the start is here.
    cut: Vec<usize>,
}

impl MySql {
    fn take(&self, key: &str, rows: &[usize], keys: &[String], chosen: &[Vec<usize>]) -> Result<Taken> {
        let gone = || Failure::from("These rows are no longer there. Reload them.");
        let all = self.kept.lock().unwrap();
        let kept = all.get(key).ok_or_else(gone)?;
        let columns = kept.table.as_ref().map(|(_, columns)| &columns[..]);
        let long: Vec<usize> = columns.map_or(Vec::new(), |all| (0..all.len()).filter(|i| is_long(&all[*i].kind)).collect());
        let places: Vec<usize> = if keys.is_empty() {
            rows.to_vec()
        } else {
            let known: HashMap<_, _> = kept.rows.iter().enumerate().map(|(i, row)| (apart(row, &kept.key, &kept.binary), i)).collect();
            keys.iter().map(|k| known.get(k).copied()).collect::<Option<_>>().ok_or_else(gone)?
        };
        if !chosen.is_empty() && chosen.len() != places.len() {
            return Err(gone());
        }
        let count = kept.names.len();
        let mut size = 0;
        let mut taken = Vec::new();
        for (n, place) in places.into_iter().enumerate() {
            let wanted = |i: &usize| chosen.get(n).is_none_or(|columns| columns.contains(i));
            let values = kept.rows.get(place).ok_or_else(gone)?;
            let mut cut = Vec::new();
            for (i, value) in values[..count].iter().enumerate().filter(|(i, _)| wanted(i)) {
                let Value::Bytes(bytes) = value else { continue };
                // Sizes of the long ones come after all columns, in order.
                let whole = match long.iter().position(|l| *l == i).map(|n| &values[count + n]) {
                    Some(Value::Bytes(size)) => std::str::from_utf8(size).ok().and_then(|s| s.parse().ok()).unwrap_or(usize::MAX),
                    _ => bytes.len(),
                };
                // What a query read is cut at `WHOLE`, so one of that size may be more.
                if whole > WHOLE || (columns.is_none() && whole == WHOLE) {
                    return Err(format!("The value of {} in row {} is too long to copy.", kept.names[i], place + 1).into());
                }
                size += whole;
                if whole > bytes.len() {
                    cut.push(i);
                }
            }
            if size > EXPORT {
                return Err("These rows are too large to copy together. Choose fewer.".into());
            }
            let fields = (0..count)
                .map(|i| match &values[i] {
                    _ if !wanted(&i) => Field::Absent,
                    Value::NULL => Field::Null,
                    value if columns.is_some_and(|all| is_shape(&all[i].kind)) => Field::Shape(whole(value, false, None).text),
                    value => field(value, kept.binary[i], kept.numbers[i]),
                })
                .collect();
            let key = columns.filter(|_| !kept.key.is_empty()).map(|all| {
                let test = kept.key.iter().map(|i| format!("{} = {}", name(&all[*i].name), literal(&values[*i], kept.binary[*i])));
                (apart(values, &kept.key, &kept.binary), test.collect::<Vec<_>>().join(" AND "))
            });
            taken.push(TakenRow { place, key, fields, cut });
        }
        Ok(Taken {
            names: kept.names.clone(),
            from: kept.from.clone(),
            fixed: columns.map_or(vec![false; count], |all| all.iter().map(is_generated).collect()),
            rows: taken,
            table: kept.table.clone(),
            binary: kept.binary.clone(),
            key: kept.key.clone(),
        })
    }

    /// Reads the long values that are cut, many rows at a time where a key finds them.
    async fn complete(&self, key: &str, taken: &mut Taken) -> Result<()> {
        let Some((page, columns)) = &taken.table else { return Ok(()) };
        let mut cut: Vec<&mut TakenRow> = taken.rows.iter_mut().filter(|row| !row.cut.is_empty()).collect();
        if taken.key.is_empty() {
            for row in cut {
                for i in std::mem::take(&mut row.cut) {
                    let value = self.cell(key, row.place, i).await?;
                    row.fields[i] = if value.binary { Field::Binary(value.text) } else { Field::Text(value.text) };
                }
            }
            return Ok(());
        }
        let long: Vec<usize> = (0..columns.len()).filter(|i| cut.iter().any(|row| row.cut.contains(i))).collect();
        let list: Vec<_> = taken.key.iter().chain(&long).map(|i| name(&columns[*i].name)).collect();
        let key_binary: Vec<bool> = taken.key.iter().map(|i| taken.binary[*i]).collect();
        let key_places: Vec<usize> = (0..taken.key.len()).collect();
        for some in cut.chunks_mut(20) {
            let tests: Vec<_> = some.iter().filter_map(|row| row.key.as_ref()).map(|(_, test)| format!("({test})")).collect();
            let text = format!("SELECT {} FROM {}.{} WHERE {}", list.join(", "), name(&page.schema), name(&page.table), tests.join(" OR "));
            let found: Vec<mysql_async::Row> = with!(self.browse, |conn| async { Ok(conn.query(text).await?) })?;
            let mut found: HashMap<String, Vec<Value>> = found
                .into_iter()
                .map(mysql_async::Row::unwrap)
                .map(|values| (apart(&values, &key_places, &key_binary), values))
                .collect();
            for row in some {
                let values = row.key.as_ref().and_then(|(key, _)| found.remove(key)).ok_or("A row is no longer there. Reload the rows.")?;
                for i in &row.cut {
                    let place = taken.key.len() + long.iter().position(|l| l == i).unwrap_or_default();
                    row.fields[*i] = field(&values[place], taken.binary[*i], false);
                }
            }
        }
        Ok(())
    }
}

fn field(value: &Value, binary: bool, number: bool) -> Field {
    match value {
        Value::NULL => Field::Null,
        Value::Bytes(bytes) if binary => Field::Binary(hex(bytes)),
        value if number => export::number(&whole(value, false, None).text),
        value => Field::Text(whole(value, false, None).text),
    }
}

fn given<T>(all: Vec<T>, kept: &[bool]) -> Vec<T> {
    all.into_iter().zip(kept).filter(|(_, kept)| **kept).map(|(one, _)| one).collect()
}

/// One statement with all rows. Columns that are `fixed` cannot be given a value.
fn insert(table: &str, names: &[String], fixed: &[bool], rows: &[Vec<Field>]) -> String {
    fn free<'a, T>(all: &'a [T], fixed: &'a [bool]) -> impl Iterator<Item = &'a T> {
        all.iter().zip(fixed).filter(|(_, fixed)| !**fixed).map(|(one, _)| one)
    }
    if rows.is_empty() {
        return String::new();
    }
    let quote = |text: &str| {
        let mut all = String::from("'");
        for c in text.chars() {
            match c {
                '\'' => all += "''",
                '\\' => all += "\\\\",
                '\0' => all += "\\0",
                '\n' => all += "\\n",
                '\r' => all += "\\r",
                '\x1a' => all += "\\Z",
                c => all.push(c),
            }
        }
        all + "'"
    };
    let value = |field: &Field| match field {
        Field::Null => "NULL".into(),
        // As if the column were not named for this row.
        Field::Absent => "DEFAULT".into(),
        Field::Number(number) => number.clone(),
        Field::Text(text) => quote(text),
        Field::Binary(hex) => format!("x'{}'", &hex[2..]),
        Field::Shape(text) => format!("ST_GeomFromText({})", quote(text)),
    };
    let list: Vec<_> = free(names, fixed).map(|n| name(n)).collect();
    let rows: Vec<_> = rows.iter().map(|row| format!("  ({})", free(row, fixed).map(value).collect::<Vec<_>>().join(", "))).collect();
    format!("INSERT INTO {} ({}) VALUES\n{};\n", name(table), list.join(", "), rows.join(",\n"))
}

/// The table behind all columns, if it is only one.
fn single(columns: &[mysql_async::Column]) -> Option<String> {
    let first = columns.first()?.org_table_str().into_owned();
    (!first.is_empty() && columns.iter().all(|c| c.org_table_str() == first)).then_some(first)
}

fn whole(value: &Value, binary: bool, size: Option<u64>) -> Whole {
    let Value::Bytes(bytes) = value else {
        return Whole { text: "NULL".into(), size: 0, binary: false, cut: false };
    };
    let size = size.unwrap_or(bytes.len() as u64);
    let text = if binary { hex(bytes) } else { String::from_utf8_lossy(bytes).into_owned() };
    Whole { text, size, binary, cut: (bytes.len() as u64) < size }
}

impl Driver for MySql {
    fn mysql(&self) -> Option<&MySql> {
        Some(self)
    }

    fn schemas(&self) -> Boxed<'_, Vec<Schema>> {
        Box::pin(async move {
            with!(self.browse, |conn| async {
                let found: Vec<String> = conn.query("SELECT SCHEMA_NAME FROM information_schema.SCHEMATA ORDER BY SCHEMA_NAME").await?;
                Ok(found.into_iter().map(|name| Schema { system: SYSTEM.contains(&name.to_lowercase().as_str()), name }).collect())
            })
        })
    }

    fn names<'a>(&'a self, schema: &'a str) -> Boxed<'a, Vec<(String, Vec<String>)>> {
        Box::pin(async move {
            with!(self.browse, |conn| async {
                let found: Vec<(String, String)> = conn
                    .exec(
                        format!(
                            "SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? \
                             ORDER BY TABLE_NAME, ORDINAL_POSITION LIMIT {NAMES}"
                        ),
                        (schema,),
                    )
                    .await?;
                Ok(grouped(
                    found,
                    |table: &(String, Vec<String>), row| table.0 == row.0,
                    |row| (row.0.clone(), Vec::new()),
                    |table, row| table.1.push(row.1),
                ))
            })
        })
    }

    fn objects<'a>(&'a self, schema: &'a str) -> Boxed<'a, Vec<Object>> {
        Box::pin(async move {
            with!(self.browse, |conn| async {
                let found: Vec<(String, String, Option<u64>, Option<String>)> = conn
                    .exec(
                        "SELECT TABLE_NAME, TABLE_TYPE, TABLE_ROWS, TABLE_COMMENT FROM information_schema.TABLES \
                         WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME",
                        (schema,),
                    )
                    .await?;
                Ok(found
                    .into_iter()
                    .map(|(name, kind, rows, comment)| {
                        let view = kind.contains("VIEW");
                        Object { name, view, rows, comment: comment.filter(|_| !view).unwrap_or_default() }
                    })
                    .collect())
            })
        })
    }

    fn table<'a>(&'a self, schema: &'a str, table: &'a str) -> Boxed<'a, Table> {
        Box::pin(async move { with!(self.browse, |conn| describe(conn, schema, table)) })
    }

    fn page<'a>(&'a self, key: &'a str, page: &'a Page) -> Boxed<'a, Rows> {
        Box::pin(async move {
            let found = with!(self.browse, |conn| read_page(conn, page))?;
            Ok(self.keep(key, found))
        })
    }

    fn query<'a>(&'a self, key: &'a str, schema: &'a str, text: &'a str, cursor: Option<usize>, write: bool) -> Boxed<'a, Rows> {
        Box::pin(async move {
            let (text, statement) = sql::pick(text, cursor)?;
            if statement.starts_with("use") {
                return Err("Choose the database above the editor.".into());
            }
            if !write && !statement.only_reads() {
                return Err(Failure::Writes);
            }
            let found = with!(self.query, |conn| self.run(conn, schema, &text, write))?;
            Ok(self.keep(key, found))
        })
    }

    fn cell<'a>(&'a self, key: &'a str, row: usize, column: usize) -> Boxed<'a, Whole> {
        Box::pin(async move {
            let (text, values) = match self.find(key, row, column)? {
                Ok(whole) => return Ok(whole),
                Err(query) => query,
            };
            with!(self.browse, |conn| async {
                let mut result = conn.exec_iter(text, values).await?;
                let binary = result.columns_ref().first().is_some_and(is_binary);
                let rows: Vec<mysql_async::Row> = result.collect().await?;
                result.drop_result().await?;
                let row = rows.into_iter().next().ok_or("This row is no longer there. Reload the rows.")?;
                Ok(whole(&row[0], binary, row.get::<Option<u64>, _>(1).flatten()))
            })
        })
    }

    fn hold(&self, key: &str, row: &str) -> Result<()> {
        let mut held = self.held.lock().unwrap();
        let rows = held.entry(key.into()).or_default();
        let all = self.kept.lock().unwrap();
        let found = all.get(key).filter(|k| !k.key.is_empty()).and_then(|kept| {
            let values = kept.rows.iter().find(|values| apart(values, &kept.key, &kept.binary) == row)?;
            let (page, columns) = kept.table.clone()?;
            Some(Held { page, columns, binary: kept.binary.clone(), key: kept.key.clone(), values: values.clone() })
        });
        rows.insert(row.into(), Arc::new(found.ok_or("This row is no longer there. Reload the rows.")?));
        Ok(())
    }

    fn release(&self, key: &str) {
        self.held.lock().unwrap().remove(key);
    }

    fn apply<'a>(&'a self, key: &'a str, changes: &'a [Change]) -> Boxed<'a, usize> {
        Box::pin(async move {
            let rows: Vec<_> = {
                let held = self.held.lock().unwrap();
                let find = |c: &'a Change| Some((c, held.get(key)?.get(&c.key)?.clone()));
                changes.iter().map(find).collect::<Option<_>>().ok_or("These changes were made on rows that are no longer there. Discard them.")?
            };
            with!(self.browse, |conn| send(conn, &rows))?;
            self.release(key);
            Ok(rows.len())
        })
    }

    fn text(&self, page: &Page) -> String {
        let mut text = format!("SELECT *\nFROM {}", name(&page.table));
        for (word, part) in [("WHERE", &page.filter), ("ORDER BY", &page.order)] {
            if !part.trim().is_empty() {
                text += &format!("\n{word} {}", part.trim());
            }
        }
        sql::close(&text)
    }

    fn export<'a>(&'a self, key: &'a str, rows: &'a [usize], keys: &'a [String], columns: &'a [Vec<usize>], format: Format) -> Boxed<'a, String> {
        Box::pin(async move {
            let mut taken = self.take(key, rows, keys, columns)?;
            self.complete(key, &mut taken).await?;
            let Taken { names, rows, from, fixed, .. } = taken;
            // Only the columns that some row has.
            let kept: Vec<bool> = (0..names.len()).map(|i| columns.is_empty() || columns.iter().any(|row| row.contains(&i))).collect();
            let names = given(names, &kept);
            let fixed = given(fixed, &kept);
            let rows: Vec<Vec<Field>> = rows.into_iter().map(|row| given(row.fields, &kept)).collect();
            if format == Format::Sql && fixed.iter().all(|f| *f) {
                return Err("The server fills in these columns by itself, so they cannot be inserted.".into());
            }
            Ok(match format {
                Format::Csv => export::separated(&names, &rows, ','),
                Format::Tsv => export::separated(&names, &rows, '\t'),
                Format::Json => export::json(&names, &rows),
                Format::Object => export::object(&names, &rows)?,
                Format::Sql => insert(from.as_deref().unwrap_or("table_name"), &names, &fixed, &rows),
            })
        })
    }

    fn forget(&self, key: &str) {
        self.kept.lock().unwrap().remove(key);
        self.release(key);
    }

    fn cancel(&self, lane: Lane) -> Boxed<'_, ()> {
        Box::pin(async move {
            let line = self.line(lane);
            if !line.busy.load(Ordering::SeqCst) {
                return Ok(());
            }
            if self.kill(line.id.load(Ordering::SeqCst)).await.is_err() && line.busy.load(Ordering::SeqCst) {
                line.abort.notify_waiters();
            }
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn column(name: &str, kind: &str, key: bool) -> Column {
        Column { name: name.into(), kind: kind.into(), nullable: true, default: None, key, extra: String::new(), comment: String::new() }
    }

    fn page() -> Page {
        Page { schema: "a`b".into(), table: "t".into(), filter: String::new(), order: String::new(), offset: 400 }
    }

    #[test]
    fn a_page_is_ordered_by_its_key_and_cuts_long_values() {
        let mut page = page();
        let columns = [column("id", "int unsigned", true), column("x", "longtext", false), column("p", "point", false)];
        assert_eq!(
            select(&page, &columns).unwrap(),
            "SELECT `id`, LEFT(`x`, 300) AS `x`, ST_AsText(`p`) AS `p`, OCTET_LENGTH(`x`) FROM `a``b`.`t` ORDER BY `id` LIMIT 201 OFFSET 400"
        );
        page.order = "x desc".into();
        page.filter = "id > 3 -- all".into();
        let text = select(&page, &columns).unwrap();
        assert!(text.contains("WHERE (\nid > 3 -- all\n) ORDER BY x desc\n, `id` DESC LIMIT"), "{text}");
        page.filter = "1); drop table t".into();
        assert!(select(&page, &columns).is_err());
    }

    #[test]
    fn an_order_is_any_sql_and_keeps_the_key() {
        let columns = [column("id", "int", true), column("x", "int", false)];
        let order = |text: &str| ordering(&Page { order: text.into(), ..page() }, &columns).ok().flatten().unwrap_or_default();
        assert_eq!(order(""), "`id`");
        assert_eq!(order("ID desc"), "ID desc\n");
        assert_eq!(order("`x` asc, id DESC"), "`x` asc, id DESC\n");
        assert_eq!(order("rand() -- why"), "rand() -- why\n, `id`");
        assert_eq!(order("x + id desc"), "x + id desc\n, `id`");
        assert!(ordering(&Page { order: "x; drop table t".into(), ..page() }, &columns).is_err());
        assert_eq!(ordering(&page(), &[column("a", "int", false)]).unwrap(), None);
    }

    #[test]
    fn values_in_a_statement_need_no_escaping() {
        let of = |text: &[u8], binary| literal(&Value::Bytes(text.to_vec()), binary);
        assert_eq!((of(b"42", false), of(b"-1.5e3", false)), ("'42'".into(), "'-1.5e3'".into()));
        assert_eq!(of(b"a'\\", false), "_utf8mb4 x'61275c'");
        assert_eq!((of(b"42", true), of(b"", false), of(b"-", false)), ("x'3432'".into(), "_utf8mb4 x''".into(), "_utf8mb4 x'2d'".into()));
    }

    #[test]
    fn rows_become_one_insert() {
        let names = ["id", "a`b", "twice"].map(String::from);
        let rows = [
            vec![Field::Number("1".into()), Field::Text("it's a\\b\n".into()), Field::Number("2".into())],
            vec![Field::Number("2".into()), Field::Binary("0x00ff".into()), Field::Null],
        ];
        assert_eq!(
            insert("t", &names, &[false, false, true], &rows),
            "INSERT INTO `t` (`id`, `a``b`) VALUES\n  (1, 'it''s a\\\\b\\n'),\n  (2, x'00ff');\n"
        );
        assert_eq!(insert("t", &names, &[false; 3], &[]), "");
    }

    #[test]
    fn errors_say_the_cause_once() {
        let refused = std::io::Error::from(std::io::ErrorKind::ConnectionRefused);
        let Failure::Lost { message } = mysql_async::Error::from(refused).into() else { panic!() };
        assert_eq!(message, "connection refused");
        let ended = std::io::Error::new(std::io::ErrorKind::UnexpectedEof, "peer closed connection without sending TLS close_notify");
        assert_eq!(Failure::from(mysql_async::Error::from(ended)), lost("The server closed the connection."));
    }

    #[test]
    fn values_are_shown_cut() {
        let bytes = |text: &str| Value::Bytes(text.as_bytes().to_vec());
        assert_eq!(show(&Value::NULL, false, None), Cell::Null);
        assert_eq!(show(&bytes(""), false, None), Cell::Text(String::new()));
        assert_eq!(show(&bytes("ñ🌊"), false, None), Cell::Text("ñ🌊".into()));
        let long = "🌊".repeat(301);
        assert_eq!(show(&bytes(&long), false, None), Cell::Part { text: "🌊".repeat(300), size: 1204, binary: false });
        assert_eq!(show(&bytes("ab"), true, Some(9)), Cell::Part { text: "0x6162".into(), size: 9, binary: true });
        assert!(whole(&bytes("ab"), false, Some(9)).cut);
    }
}
