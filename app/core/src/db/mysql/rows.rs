//! One row at a time: adding, deleting, what refers to it, and what a delete takes along.

use super::super::{Failure, Result};
use super::{Conn, Page, Value, apart, columns, identity, is_long, name, place::Db, tables};
use mysql_async::{Row, prelude::Queryable};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

pub fn whole(db: &Db, table: &str) -> String {
    format!("{}.{}", name(&db.database), name(table))
}

fn page(db: &Db, table: &str) -> Page {
    Page { schema: db.database.clone(), table: table.into(), filter: String::new(), order: String::new(), offset: 0 }
}

/// The columns that tell a row apart, with their names.
async fn key_of(conn: &mut Conn, db: &Db, table: &str) -> Result<(Vec<usize>, Vec<super::Column>)> {
    let all = columns(conn, &db.database, table).await?;
    let key = identity(conn, &page(db, table), &all).await?.map_err(Failure::from)?;
    Ok((key, all))
}

/// The parts of a key as the rows of a page have it: values in SQL, and none has a comma.
fn parts(key: &str) -> Result<Vec<&str>> {
    let good = |p: &&str| {
        let text = p.strip_prefix("_utf8mb4 ").unwrap_or(p);
        let inner = text.strip_prefix('x').unwrap_or(text);
        inner.len() >= 2 && inner.starts_with('\'') && inner.ends_with('\'') && inner[1..inner.len() - 1].bytes().all(|b| b.is_ascii_hexdigit() || b"+-.eE".contains(&b))
    };
    let all: Vec<_> = key.split(',').collect();
    if all.iter().all(good) { Ok(all) } else { Err("This row is no longer there. Reload the rows.".into()) }
}

/// A condition that only one row meets.
async fn only(conn: &mut Conn, db: &Db, table: &str, key: &str) -> Result<String> {
    let (places, all) = key_of(conn, db, table).await?;
    let parts = parts(key)?;
    if parts.len() != places.len() {
        return Err("The key of this table changed. Reload the rows.".into());
    }
    Ok(places.iter().zip(parts).map(|(i, v)| format!("{} = {v}", name(&all[*i].name))).collect::<Vec<_>>().join(" AND "))
}

/// Adds a row. Answers its key. Columns that are not given get their default.
pub async fn insert(db: &Db, table: &str, cells: &BTreeMap<String, Option<String>>) -> Result<Option<String>> {
    let mut conn = db.writer().await?;
    strict(&mut conn).await?;
    let names: Vec<_> = cells.keys().map(|n| name(n)).collect();
    let marks = vec!["?"; names.len()].join(", ");
    let values: Vec<Value> = cells.values().map(|v| v.as_ref().map_or(Value::NULL, |t| Value::Bytes(t.clone().into_bytes()))).collect();
    conn.exec_drop(format!("INSERT INTO {} ({}) VALUES ({marks})", whole(db, table), names.join(", ")), if values.is_empty() { mysql_async::Params::Empty } else { values.into() }).await?;
    let id = conn.last_insert_id().filter(|n| *n > 0);
    // Without a key there is nothing to show it by.
    let Ok((key, all)) = key_of(&mut conn, db, table).await else { return Ok(None) };
    let mut test = Vec::new();
    let mut given = Vec::new();
    for i in &key {
        let column = &all[*i];
        match (cells.get(&column.name).cloned().flatten(), id) {
            (Some(text), _) => {
                test.push(format!("{} = ?", name(&column.name)));
                given.push(Value::Bytes(text.into_bytes()));
            }
            (None, Some(id)) if column.extra.contains("auto_increment") => test.push(format!("{} = {id}", name(&column.name))),
            _ => return Ok(None),
        }
    }
    let list: Vec<_> = key.iter().map(|i| name(&all[*i].name)).collect();
    // As text, as the rows of a page come.
    let sql = format!("SELECT {} FROM {} WHERE {}", list.join(", "), whole(db, table), test.join(" AND "));
    let sql = given.iter().fold(sql, |sql, v| sql.replacen('?', &super::literal(v, false), 1));
    let mut found = conn.query_iter(sql).await?;
    let binary: Vec<_> = found.columns_ref().iter().map(super::is_binary).collect();
    let row: Option<Row> = found.next().await?;
    found.drop_result().await?;
    Ok(row.map(|r| apart(&r.unwrap(), &(0..key.len()).collect::<Vec<_>>(), &binary)))
}

/// Else a server may cut a value that does not fit, and only warn.
pub async fn strict(conn: &mut Conn) -> Result<()> {
    Ok(conn.query_drop("SET SESSION sql_mode = CONCAT_WS(',', NULLIF(@@sql_mode, ''), 'STRICT_ALL_TABLES')").await?)
}

pub async fn delete(db: &Db, table: &str, key: &str) -> Result<()> {
    let mut conn = db.writer().await?;
    let test = only(&mut conn, db, table, key).await?;
    conn.query_drop(format!("DELETE FROM {} WHERE {test}", whole(db, table))).await?;
    if conn.affected_rows() == 0 { Err("This row is no longer there. Reload the rows.".into()) } else { Ok(()) }
}

#[derive(Debug, Serialize)]
pub struct Ref {
    table: String,
    field: String,
    count: u64,
    /// Finds them.
    #[serde(rename = "where")]
    test: String,
}

type Linked = (String, String, String, String, String);

/// What refers to a table: the table, its foreign key, its column, the column that it holds and what a delete does.
async fn linked(conn: &mut Conn, db: &Db, table: &str) -> Result<Vec<Linked>> {
    Ok(conn
        .exec(
            "SELECT k.TABLE_NAME, k.CONSTRAINT_NAME, k.COLUMN_NAME, k.REFERENCED_COLUMN_NAME, r.DELETE_RULE FROM information_schema.KEY_COLUMN_USAGE k \
             JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME \
             AND r.TABLE_NAME = k.TABLE_NAME WHERE k.TABLE_SCHEMA = ? AND k.REFERENCED_TABLE_SCHEMA = ? AND k.REFERENCED_TABLE_NAME = ? \
             ORDER BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION",
            (&db.database, &db.database, table),
        )
        .await?)
}

/// How many rows of others refer to a row.
pub async fn refs(conn: &mut Conn, db: &Db, table: &str, key: &str) -> Result<Vec<Ref>> {
    let test = only(conn, db, table, key).await?;
    let mut out = Vec::new();
    for (from, link, column, to, _) in linked(conn, db, table).await? {
        // One of several columns does not say which row it is.
        if out.iter().any(|(_, l, f): &(Ref, String, String)| *l == link && *f == from) {
            out.retain(|(_, l, f)| !(*l == link && *f == from));
            continue;
        }
        let mut found = conn.query_iter(format!("SELECT {} FROM {} WHERE {test}", name(&to), whole(db, table))).await?;
        let binary = found.columns_ref().first().is_some_and(super::is_binary);
        let row: Option<Row> = found.next().await?;
        found.drop_result().await?;
        let Some(value) = row.map(|r| r.unwrap().remove(0)).filter(|v| *v != Value::NULL) else { continue };
        let test = format!("{} = {}", name(&column), readable(&value, binary));
        let count = conn.query_first(format!("SELECT COUNT(*) FROM {} WHERE {test}", whole(db, &from))).await?;
        out.push((Ref { table: from.clone(), field: column, count: count.unwrap_or_default(), test }, link, from));
    }
    Ok(out.into_iter().map(|(r, ..)| r).collect())
}

/// A value as someone would write it, where that is safe.
fn readable(value: &Value, binary: bool) -> String {
    match value {
        Value::Bytes(b) if !binary && b.len() < 200 && b.iter().all(|b| (b' '..=b'~').contains(b) && !b"'\\".contains(b)) => {
            let text = String::from_utf8_lossy(b);
            if text.parse::<i64>().is_ok_and(|n| n.to_string() == text) { text.into_owned() } else { format!("'{text}'") }
        }
        value => super::literal(value, binary),
    }
}

#[derive(Debug, Default, Serialize)]
pub struct Tried {
    gone: Vec<Lost>,
    emptied: Vec<Lost>,
    stopped: String,
}

#[derive(Debug, Serialize)]
pub struct Lost {
    table: String,
    count: u64,
}

/// What a delete takes along. It is done in a transaction that is taken back.
pub async fn try_delete(db: &Db, table: &str, key: &str) -> Result<Tried> {
    let mut conn = db.writer().await?;
    conn.query_drop("SET SESSION innodb_lock_wait_timeout = 3").await?;
    let test = only(&mut conn, db, table, key).await?;
    // Every table that it can reach, and the columns that it can empty.
    let (mut reached, mut empty, mut next) = (BTreeSet::from([table.to_owned()]), BTreeSet::new(), vec![table.to_owned()]);
    let mut holds = Vec::new();
    while let Some(one) = next.pop() {
        for (from, _, column, to, rule) in linked(&mut conn, db, &one).await? {
            match rule.as_str() {
                "CASCADE" => {
                    if reached.insert(from.clone()) {
                        next.push(from);
                    }
                }
                "SET NULL" => _ = empty.insert((from, column)),
                _ if one == table => holds.push((from, column, to)),
                _ => {}
            }
        }
    }
    let counts: Vec<String> = reached.iter().map(|t| format!("(SELECT COUNT(*) FROM {})", whole(db, t))).collect();
    let nulls: Vec<String> = empty.iter().map(|(t, c)| format!("(SELECT COUNT(*) FROM {} WHERE {} IS NULL)", whole(db, t), name(c))).collect();
    let look = format!("SELECT {}", counts.into_iter().chain(nulls).collect::<Vec<_>>().join(", "));
    let read = |row: Option<Row>| row.map(|r| r.unwrap().into_iter().map(|v| mysql_async::from_value::<i64>(v)).collect::<Vec<_>>()).unwrap_or_default();
    conn.query_drop("START TRANSACTION").await?;
    let before = read(conn.query_first(&look).await?);
    let done = conn.query_drop(format!("DELETE FROM {} WHERE {test}", whole(db, table))).await;
    let answer = match done {
        Ok(()) => {
            let after = read(conn.query_first(&look).await?);
            let less = |i: usize| (before[i] - after[i]).unsigned_abs();
            let gone = reached.iter().enumerate().map(|(i, t)| Lost { table: t.clone(), count: less(i) - u64::from(t == table && less(i) > 0) });
            let emptied = empty.iter().enumerate().map(|(i, (t, _))| Lost { table: t.clone(), count: (after[reached.len() + i] - before[reached.len() + i]).max(0) as u64 });
            Ok(Tried { gone: gone.filter(|l| l.count > 0).collect(), emptied: emptied.filter(|l| l.count > 0).collect(), stopped: String::new() })
        }
        // ER_ROW_IS_REFERENCED_2
        Err(mysql_async::Error::Server(e)) if e.code == 1451 => {
            let mut by = Vec::new();
            for (from, column, to) in holds {
                let n: u64 = conn
                    .query_first(format!("SELECT COUNT(*) FROM {} WHERE {} IN (SELECT {} FROM {} WHERE {test})", whole(db, &from), name(&column), name(&to), whole(db, table)))
                    .await?
                    .unwrap_or_default();
                if n > 0 {
                    by.push(format!("{n} {} it, by {from}.{column}", if n == 1 { "row needs" } else { "rows need" }));
                }
            }
            let stopped = if by.is_empty() {
                "It cannot be deleted, because a row that would go with it is needed by another.".into()
            } else {
                format!("It cannot be deleted while {}. The relation says so, and you can change it in the diagram.", by.join(", and "))
            };
            Ok(Tried { stopped, ..Tried::default() })
        }
        Err(e) => Err(e.into()),
    };
    conn.query_drop("ROLLBACK").await?;
    answer
}

#[derive(Debug, Serialize)]
pub struct Named {
    id: String,
    name: String,
}

/// Some rows of a table to choose from, by its key and what they are called.
pub async fn names(conn: &mut Conn, db: &Db, table: &str) -> Result<Vec<Named>> {
    let all = columns(conn, &db.database, table).await?;
    let keys: Vec<_> = all.iter().filter(|c| c.key).collect();
    let [key] = keys[..] else { return Ok(Vec::new()) };
    let called = ["name", "title", "email", "label"].iter().find_map(|n| all.iter().find(|c| c.name.eq_ignore_ascii_case(n)));
    let label = called.map_or("''".into(), |c| if is_long(&c.kind) { format!("LEFT({}, 100)", name(&c.name)) } else { name(&c.name) });
    let order = if key.extra.contains("auto_increment") { "DESC" } else { "ASC" };
    let rows: Vec<Row> = conn.query(format!("SELECT {}, {label} FROM {} ORDER BY 1 {order} LIMIT 100", name(&key.name), whole(db, table))).await?;
    let text = |r: &Row, i: usize| r.get_opt::<Option<String>, _>(i).and_then(|v| v.ok()).flatten().unwrap_or_default();
    Ok(rows.iter().map(|r| Named { id: text(r, 0), name: text(r, 1) }).collect())
}

/// How the server finds the rows of a condition, in a word or two.
pub async fn how(conn: &mut Conn, db: &Db, table: &str, filter: &str) -> Result<String> {
    if filter.trim().is_empty() {
        return Ok(String::new());
    }
    let row: Option<Row> = conn.query_first(format!("EXPLAIN SELECT * FROM {} WHERE (\n{filter}\n)", whole(db, table))).await?;
    let of = |column: &str| row.as_ref().and_then(|r| r.get_opt::<Option<String>, _>(column)).and_then(|v| v.ok()).flatten();
    Ok(match (of("type").as_deref(), of("key")) {
        (Some("ALL"), _) => "reads every row".into(),
        (_, Some(key)) if key == "PRIMARY" => "by key".into(),
        (_, Some(key)) => format!("index {key}"),
        _ => String::new(),
    })
}

#[derive(Debug, serde::Deserialize)]
pub struct Question {
    id: String,
    table: String,
    /// Conditions on the rows as they are now: those that do not fit, and those that are cut.
    bad: Option<String>,
    cut: Option<String>,
    /// The value that does not fit.
    value: Option<String>,
}

#[derive(Debug, Default, Serialize)]
pub struct Checked {
    rows: u64,
    bad: u64,
    cut: u64,
    values: Vec<String>,
}

/// What a change of the tables finds in the rows.
pub async fn check(db: &Db, questions: Vec<Question>) -> Result<BTreeMap<String, Checked>> {
    let mut conn = db.reader().await?;
    let mut out = BTreeMap::new();
    for q in questions {
        let from = whole(db, &q.table);
        let mut a = Checked { rows: conn.query_first(format!("SELECT COUNT(*) FROM {from}")).await?.unwrap_or_default(), ..Checked::default() };
        if let Some(cut) = q.cut {
            a.cut = conn.query_first(format!("SELECT COUNT(*) FROM {from} WHERE {cut}")).await?.unwrap_or_default();
        }
        if let Some(bad) = q.bad {
            // It may refer to a table that is new too, and then no row fits.
            a.bad = conn.query_first(format!("SELECT COUNT(*) FROM {from} WHERE {bad}")).await.unwrap_or(Some(a.rows)).unwrap_or_default();
            if let Some(value) = q.value.filter(|_| a.bad > 0) {
                let found: Vec<Option<String>> = conn
                    .query(format!("SELECT DISTINCT LEFT(CAST({value} AS CHAR), 100) FROM {from} WHERE ({bad}) AND {value} IS NOT NULL LIMIT 3"))
                    .await
                    .unwrap_or_default();
                a.values = found.into_iter().flatten().collect();
            }
        }
        out.insert(q.id, a);
    }
    Ok(out)
}

/// Adds made-up rows, but those that do not fit, as one that is there already. Answers how many went in.
pub async fn fill(db: &Db, table: &str, rows: Vec<BTreeMap<String, Option<String>>>) -> Result<usize> {
    let mut conn = db.writer().await?;
    strict(&mut conn).await?;
    conn.query_drop("START TRANSACTION").await?;
    let (mut done, mut wrong) = (0, None);
    for cells in &rows {
        let names: Vec<_> = cells.keys().map(|n| name(n)).collect();
        let values: Vec<Value> = cells.values().map(|v| v.as_ref().map_or(Value::NULL, |t| Value::Bytes(t.clone().into_bytes()))).collect();
        let marks = vec!["?"; names.len()].join(", ");
        let sql = format!("INSERT INTO {} ({}) VALUES ({marks})", whole(db, table), names.join(", "));
        match conn.exec_drop(sql, if values.is_empty() { mysql_async::Params::Empty } else { values.into() }).await {
            Ok(()) => done += 1,
            Err(mysql_async::Error::Server(e)) => wrong = Some(e.message),
            Err(e) => return Err(e.into()),
        }
    }
    conn.query_drop("COMMIT").await?;
    match wrong {
        Some(why) if done == 0 => Err(format!("No made-up row fits {table}: {why}").into()),
        _ => Ok(done),
    }
}

/// Changes when the tables or their rows do, as far as the server tells.
pub async fn version(conn: &mut Conn, db: &Db) -> Result<String> {
    tables::live(conn).await;
    let text = "SELECT CONCAT_WS(' ', TABLE_NAME, CREATE_TIME, UPDATE_TIME, TABLE_ROWS, AUTO_INCREMENT) FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME";
    let all: Vec<Option<String>> = conn.exec(text, (&db.database,)).await?;
    Ok(all.into_iter().flatten().collect::<Vec<_>>().join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_is_only_values() {
        assert_eq!(parts("'12',_utf8mb4 x'61',x'00'").unwrap().len(), 3);
        for bad in ["1 OR 1", "'1' OR '1'", "'x'", "", "x'1' --"] {
            assert!(parts(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn values_read_well_or_stay_safe() {
        let of = |t: &str| readable(&Value::Bytes(t.as_bytes().to_vec()), false);
        assert_eq!((of("12"), of("a-b"), of("007")), ("12".into(), "'a-b'".into(), "'007'".into()));
        assert!(of("it's").starts_with("_utf8mb4 x'"));
    }
}
