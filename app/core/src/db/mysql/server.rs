//! What a server does now, and whether a database of it is well.

use super::super::Result;
use super::{Conn, name, place::Db, tables};
use mysql_async::{Row, prelude::Queryable};
use serde::Serialize;
use std::time::Instant;

#[derive(Debug, Serialize)]
pub struct Table {
    name: String,
    rows: u64,
    data: u64,
    index: u64,
}

#[derive(Debug, Serialize)]
pub struct Running {
    id: u64,
    user: String,
    from: String,
    what: String,
    seconds: u64,
    state: String,
    /// Of this Brisa.
    mine: bool,
}

#[derive(Debug, Serialize)]
pub struct Server {
    version: String,
    up: u64,
    connections: u64,
    most: u64,
    tables: Vec<Table>,
    running: Vec<Running>,
}

fn text(row: &Row, i: usize) -> String {
    row.get_opt::<Option<String>, _>(i).and_then(|v| v.ok()).flatten().unwrap_or_default()
}

async fn number(conn: &mut Conn, sql: &str) -> u64 {
    super::dump::setting(conn, sql).await.and_then(|v| v.parse().ok()).unwrap_or_default()
}

/// `MySQL 8.4.3`.
pub async fn version(conn: &mut Conn) -> Result<String> {
    let full = tables::version(conn).await?;
    let number = full.split('-').find(|p| p.starts_with(|c: char| c.is_ascii_digit()) && !p.starts_with("5.5.5")).unwrap_or(&full).to_owned();
    Ok(format!("{} {number}", if full.contains("Maria") { "MariaDB" } else { "MySQL" }))
}

pub async fn read(conn: &mut Conn, db: &Db) -> Result<Server> {
    tables::live(conn).await;
    let own = db.my().ids();
    let rows: Vec<Row> = conn
        .query("SELECT ID, USER, HOST, INFO, TIME, STATE, COMMAND FROM information_schema.PROCESSLIST WHERE ID <> CONNECTION_ID()")
        .await?;
    // Asleep, but with a transaction open that may hold rows. It takes a right of its own to see them.
    let open: Vec<(u64, u64)> = conn
        .query("SELECT trx_mysql_thread_id, TIMESTAMPDIFF(SECOND, trx_started, NOW()) FROM information_schema.INNODB_TRX WHERE trx_started < NOW() - INTERVAL 5 SECOND")
        .await
        .unwrap_or_default();
    let mut running = Vec::new();
    for r in &rows {
        let id: u64 = text(r, 0).parse().unwrap_or_default();
        let held = open.iter().find(|(thread, _)| *thread == id);
        let command = text(r, 6);
        let sleeps = command == "Sleep";
        let served = matches!(command.as_str(), "Daemon" | "Binlog Dump" | "Binlog Dump GTID" | "Connect" | "Slave_IO" | "Slave_SQL" | "Slave_worker") || matches!(text(r, 1).as_str(), "system user" | "event_scheduler");
        if served || (sleeps && held.is_none()) {
            continue;
        }
        running.push(Running {
            id,
            user: text(r, 1),
            from: text(r, 2).rsplit_once(':').map_or_else(|| text(r, 2), |(host, _)| host.to_owned()),
            what: Some(text(r, 3)).filter(|t| !t.is_empty()).unwrap_or(command).chars().take(2000).collect(),
            seconds: held.map_or_else(|| text(r, 4).parse().unwrap_or_default(), |(_, s)| *s),
            state: if sleeps { "Holds rows, its transaction is open".into() } else { text(r, 5) },
            mine: own.iter().any(|n| u64::from(*n) == id),
        });
    }
    running.sort_by_key(|r| std::cmp::Reverse(r.seconds));
    let all = tables::list(conn, &db.database).await?;
    Ok(Server {
        version: version(conn).await?,
        up: number(conn, "SHOW GLOBAL STATUS LIKE 'Uptime'").await,
        connections: number(conn, "SHOW GLOBAL STATUS LIKE 'Threads_connected'").await,
        most: number(conn, "SHOW GLOBAL VARIABLES LIKE 'max_connections'").await,
        tables: all.into_iter().filter(|t| !t.view).map(|t| Table { name: t.name, rows: t.rows.unwrap_or_default(), data: t.data, index: t.index }).collect(),
        running,
    })
}

/// Stops a query. A connection that only holds rows is closed, which takes its transaction back.
pub async fn stop(conn: &mut Conn, id: u64) -> Result<()> {
    let sleeps: Option<String> = conn.exec_first("SELECT COMMAND FROM information_schema.PROCESSLIST WHERE ID = ?", (id,)).await?;
    let Some(command) = sleeps else { return Ok(()) };
    match conn.query_drop(format!("KILL {}{id}", if command == "Sleep" { "" } else { "QUERY " })).await {
        // ER_NO_SUCH_THREAD: it ended by itself.
        Err(mysql_async::Error::Server(e)) if e.code == 1094 => Ok(()),
        done => Ok(done?),
    }
}

#[derive(Debug, Serialize)]
pub struct Bad {
    table: String,
    #[serde(rename = "where")]
    test: String,
    text: String,
}

#[derive(Debug, Serialize)]
pub struct Problem {
    name: &'static str,
    state: &'static str,
    text: String,
    rows: Vec<Bad>,
}

fn problem(name: &'static str, state: &'static str, text: impl Into<String>) -> Problem {
    Problem { name, state, text: text.into(), rows: vec![] }
}

fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// The rows of a table that meet a condition, five at most, named by their key.
async fn rows_where(conn: &mut Conn, db: &Db, table: &str, keys: &[&str], value: &str, from: &str, test: &str, say: impl Fn(&str) -> String) -> Result<Vec<Bad>> {
    let list: Vec<_> = keys.iter().map(|k| format!("{}.{}", name(table), name(k))).chain([value.to_owned()]).collect();
    let sql = format!("SELECT {} FROM {}.{} {from} WHERE {test} LIMIT 5", list.join(", "), name(&db.database), name(table));
    let rows: Vec<Row> = conn.query(sql).await?;
    Ok(rows
        .iter()
        .map(|r| {
            let own: Vec<_> = (0..keys.len()).map(|i| text(r, i)).collect();
            let literal = |t: &String| super::literal(&super::Value::Bytes(t.clone().into_bytes()), false);
            Bad {
                table: table.into(),
                test: if keys.is_empty() { test.into() } else { keys.iter().zip(&own).map(|(k, v)| format!("{} = {}", name(k), if v.parse::<i64>().is_ok() { v.clone() } else { literal(v) })).collect::<Vec<_>>().join(" AND ") },
                text: format!("{table} {} {}", own.join(" / "), say(&text(r, keys.len()))),
            }
        })
        .collect())
}

/// The biggest number that a column holds.
fn top(kind: &str) -> Option<u64> {
    let bits = match super::base(kind) {
        "tinyint" => 8,
        "smallint" => 16,
        "mediumint" => 24,
        "int" => 32,
        "bigint" => 64,
        _ => return None,
    };
    Some(if kind.contains("unsigned") { u64::MAX >> (64 - bits) } else { u64::MAX >> (65 - bits) })
}

/// Reads all of the database and changes nothing.
pub async fn test(db: &Db) -> Result<Vec<Problem>> {
    let mut conn = db.reader().await?;
    let start = Instant::now();
    conn.ping().await?;
    let ping = start.elapsed().as_millis().max(1);
    tables::live(&mut conn).await;
    let all = tables::read(&mut conn, &db.database).await?;
    let can = if db.saved.options.read_only { "only reads".to_owned() } else { "may change tables and rows, as far as the server lets it,".into() };
    let mut out = vec![problem("Server", "good", format!("{} answers in {ping} ms, and Brisa {can} as {}.", version(&mut conn).await?, db.connection.user))];

    let start = Instant::now();
    let (mut total, mut broken) = (0, Vec::new());
    for t in &all.tables {
        match conn.query_first::<u64, _>(format!("SELECT COUNT(*) FROM {}.{}", name(&db.database), name(&t.name))).await {
            Ok(n) => total += if t.view { 0 } else { n.unwrap_or_default() },
            Err(mysql_async::Error::Server(e)) => broken.push(Bad { table: t.name.clone(), test: String::new(), text: format!("{}: {}.", t.name, e.message) }),
            Err(e) => return Err(e.into()),
        }
    }
    let state = if broken.is_empty() { "good" } else { "bad" };
    let said = if broken.is_empty() { format!("All can be read. {total} rows, in {} ms.", start.elapsed().as_millis().max(1)) } else { format!("{} cannot be read.", broken.len()) };
    out.push(Problem { rows: broken, ..problem("Tables", state, said) });

    let ran = super::migrations::state(&mut conn, db).await?;
    let pending = ran.migrations.iter().filter(|m| m.at.is_none()).count();
    out.push(if db.saved.loose {
        problem("Migrations", "off", "This database has none.")
    } else if ran.stopped.is_some() {
        problem("Migrations", "bad", "One stopped halfway. Go on with it in Migrations.")
    } else if pending > 0 {
        problem("Migrations", "bad", format!("{} to run, in Migrations.", plural(pending, "is", "are")))
    } else {
        problem("Migrations", "good", if ran.migrations.is_empty() { "The project has none yet.".into() } else { if ran.migrations.len() == 1 { "It ran.".into() } else { format!("All {} ran.", ran.migrations.len()) } })
    });

    let keys = |table: &str| all.columns.iter().filter(|c| c.table == table && c.key).map(|c| c.name.as_str()).collect::<Vec<_>>();
    let mut bad = Vec::new();
    for c in &all.checks {
        let column = all.columns.iter().find(|x| x.table == c.table && c.sql.contains(&name(&x.name)));
        let value = column.map_or("''".into(), |x| name(&x.name));
        bad.extend(rows_where(&mut conn, db, &c.table, &keys(&c.table), &value, "", &format!("NOT ({})", c.sql), |v| format!("has \"{v}\", which has to be {}.", c.sql)).await.unwrap_or_default());
    }
    let judge = |title: &'static str, mut bad: Vec<Bad>, good: &str| {
        let text = if bad.is_empty() { good.to_owned() } else { format!("{} not fit.", plural(bad.len(), "row does", "rows do")) };
        let state = if bad.is_empty() { "good" } else { "bad" };
        bad.truncate(5);
        Problem { rows: bad, ..problem(title, state, text) }
    };
    out.push(judge("Rows fit their tables", bad, "Every value is one that its column takes."));

    let mut lost = Vec::new();
    for (i, l) in all.links.iter().enumerate() {
        // Relations by one column. MySQL itself does not check the others either once they are in.
        let same = |o: &tables::Link| o.table == l.table && o.name == l.name;
        if l.schema.is_some() || all.links.iter().enumerate().any(|(j, o)| i != j && same(o)) {
            continue;
        }
        let own = format!("{}.{}", name(&l.table), name(&l.column));
        let from = format!("LEFT JOIN {}.{} AS brisa_to ON brisa_to.{} = {own}", name(&db.database), name(&l.to), name(&l.field));
        let test = format!("{own} IS NOT NULL AND brisa_to.{} IS NULL", name(&l.field));
        lost.extend(rows_where(&mut conn, db, &l.table, &keys(&l.table), &own, &from, &test, |v| format!("refers to {} {v}, which is gone.", l.to)).await?);
    }
    out.push(judge("Relations", lost, if all.links.is_empty() { "There are none." } else { "Every reference leads to a row." }));

    let old: Vec<String> = all.columns.iter().filter(|c| c.collation.as_deref().is_some_and(|k| !k.starts_with("utf8mb4") && !k.starts_with("ascii"))).map(|c| format!("{}.{}", c.table, c.name)).collect();
    out.push(if old.is_empty() {
        problem("Text", "good", "Every table uses utf8mb4, so any language and emoji fit.")
    } else {
        problem("Text", "bad", format!("Not every text fits in {}{}, which is not utf8mb4.", old[..old.len().min(3)].join(", "), if old.len() > 3 { format!(" and {} more", old.len() - 3) } else { String::new() }))
    });

    let counted = all.columns.iter().filter(|c| c.extra.contains("auto_increment"));
    let room = counted.filter_map(|c| Some((c, all.tables.iter().find(|t| t.name == c.table)?.next?.saturating_sub(1), top(&c.kind)?)));
    let fullest = room.max_by(|a, b| (a.1 as f64 / a.2 as f64).total_cmp(&(b.1 as f64 / b.2 as f64)));
    out.push(match fullest {
        None => problem("Room", "good", "No table counts its rows."),
        Some((c, n, most)) => problem("Room", if n > most / 10 * 8 { "bad" } else { "good" }, format!("The key of {} got to {n} of {most}.", c.table)),
    });
    let _ = conn.disconnect().await;
    Ok(out)
}
