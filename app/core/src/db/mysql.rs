//! MySQL 8, and MariaDB as far as it is the same.

use super::{
    Boxed, Cell, Column, Driver, Failure, ForeignKey, Head, Index, Lane, Object, Page, Result, Rows, Table, Whole, sql,
    store::{Connection, Secret, Tls},
};
use mysql_async::{Conn, Opts, OptsBuilder, SslOpts, Value, consts::ColumnType, prelude::Queryable};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        Mutex,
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
            None => Err(lost("The connection was lost.")),
            Some($conn) => tokio::select! {
                result = $work => result,
                _ = line.abort.notified() => Err(lost("The server did not answer, so the connection was closed.")),
            },
        };
        line.done(guard, result)
    }};
}

/// The rows behind a grid, to open a value that it shows cut.
struct Kept {
    rows: Vec<Vec<Value>>,
    binary: Vec<bool>,
    /// For a table: its page, columns and which of them find a row again.
    table: Option<(Page, Vec<Column>)>,
}

pub struct MySql {
    opts: Opts,
    browse: Line,
    query: Line,
    kept: Mutex<HashMap<String, Kept>>,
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
    Head { name: column.name_str().into_owned(), number }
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
    let mut text = format!("SELECT {} FROM {}", list.join(", "), source(page));
    if let Some(order) = ordering(page, columns) {
        text += &format!(" ORDER BY {order}");
    }
    Ok(format!("{text} LIMIT {} OFFSET {}", PAGE + 1, page.offset))
}

/// The table with its filter, on lines of its own: it may end in a comment.
fn source(page: &Page) -> String {
    let table = format!("{}.{}", name(&page.schema), name(&page.table));
    if page.filter.trim().is_empty() { table } else { format!("{table} WHERE (\n{}\n)", page.filter) }
}

/// The primary key always takes part, or rows could move between pages.
fn ordering(page: &Page, columns: &[Column]) -> Option<String> {
    let way = if page.order.as_ref().is_some_and(|o| o.descending) { " DESC" } else { "" };
    let first = page.order.as_ref().map(|o| o.column.as_str());
    let keys = columns.iter().filter(|c| c.key).map(|c| c.name.as_str()).filter(|k| Some(*k) != first);
    let all: Vec<_> = first.into_iter().chain(keys).map(|c| format!("{}{way}", name(c))).collect();
    (!all.is_empty()).then(|| all.join(", "))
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
    if let Some(order) = &page.order
        && !columns.iter().any(|c| c.name == order.column)
    {
        return Err(format!("There is no column {}.", order.column).into());
    }
    let text = select(page, &columns)?;
    let start = Instant::now();
    let result = conn.query_iter(text).await?;
    let heads: Vec<_> = result.columns_ref().iter().take(columns.len()).map(head).collect();
    let binary: Vec<_> = result.columns_ref().iter().take(columns.len()).map(is_binary).collect();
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
    Ok((
        Rows { columns: heads, rows: shown, more, affected: None, took: start.elapsed().as_millis() as u64 },
        Kept { rows, binary, table: Some((page.clone(), columns)) },
    ))
}

impl MySql {
    pub async fn open(connection: &Connection, password: Option<String>, tunnel: Option<u16>) -> Result<Self> {
        let opts = options(connection, password, tunnel);
        let browse = dial(&opts).await?;
        let query = dial(&opts).await?;
        Ok(Self {
            opts,
            browse: Line::new(browse),
            query: Line::new(query),
            kept: Mutex::default(),
            current: Lock::new(connection.database.clone()),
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
        Ok((Rows { columns: heads, rows: shown, more, affected, took }, Kept { rows, binary, table: None }))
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
            let order = ordering(page, columns).map(|o| format!(" ORDER BY {o}")).unwrap_or_default();
            let at = page.offset + row as u64;
            return Ok(Err((format!("{head} {}{order} LIMIT 1 OFFSET {at}", source(page)), vec![])));
        }
        let test: Vec<_> = keys.iter().map(|(c, _)| format!("{} = ?", name(&c.name))).collect();
        let text = format!("{head} {}.{} WHERE {}", name(&page.schema), name(&page.table), test.join(" AND "));
        Ok(Err((text, keys.into_iter().map(|(_, v)| v.clone()).collect())))
    }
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
    fn schemas(&self) -> Boxed<'_, Vec<String>> {
        Box::pin(async move {
            with!(self.browse, |conn| async {
                Ok(conn.query("SELECT SCHEMA_NAME FROM information_schema.SCHEMATA ORDER BY SCHEMA_NAME").await?)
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

    fn forget(&self, key: &str) {
        self.kept.lock().unwrap().remove(key);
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
    use crate::db::Order;

    fn column(name: &str, kind: &str, key: bool) -> Column {
        Column { name: name.into(), kind: kind.into(), nullable: true, default: None, key, extra: String::new(), comment: String::new() }
    }

    #[test]
    fn a_page_is_ordered_by_its_key_and_cuts_long_values() {
        let mut page = Page { schema: "a`b".into(), table: "t".into(), filter: String::new(), order: None, offset: 400 };
        let columns = [column("id", "int unsigned", true), column("x", "longtext", false), column("p", "point", false)];
        assert_eq!(
            select(&page, &columns).unwrap(),
            "SELECT `id`, LEFT(`x`, 300) AS `x`, ST_AsText(`p`) AS `p`, OCTET_LENGTH(`x`) FROM `a``b`.`t` ORDER BY `id` LIMIT 201 OFFSET 400"
        );
        page.order = Some(Order { column: "x".into(), descending: true });
        page.filter = "id > 3 -- all".into();
        let text = select(&page, &columns).unwrap();
        assert!(text.contains("WHERE (\nid > 3 -- all\n) ORDER BY `x` DESC, `id` DESC LIMIT"), "{text}");
        page.filter = "1); drop table t".into();
        assert!(select(&page, &columns).is_err());
        assert_eq!(ordering(&Page { order: None, ..page }, &[column("a", "int", false)]), None);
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
