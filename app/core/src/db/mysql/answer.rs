//! Queries of the panel: one statement or several, together in one transaction, with the plan of the last one.

use super::super::{Failure, Result, Rows};
use super::{MySql, WHOLE, export, field, name, sql};
use mysql_async::{Row, prelude::Queryable};
use serde::Serialize;
use std::{collections::HashMap, time::Instant};

#[derive(Debug, Serialize)]
pub struct Answer {
    rows: Option<Rows>,
    json: String,
    changed: u64,
    /// The number that a new row got.
    last: Option<u64>,
    took: u64,
    /// As MySQL writes it, with its indentation.
    plan: Vec<String>,
}

/// Fills in `:name`, outside texts, names and comments. Empty is `NULL`.
pub fn bind(text: &str, values: &HashMap<String, String>) -> String {
    let bytes = text.as_bytes();
    let word = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
    let mut out = String::new();
    let (mut i, mut from) = (0, 0);
    while i < bytes.len() {
        let rest = &bytes[i..];
        if matches!(bytes[i], b'\'' | b'"' | b'`') {
            i = sql::quoted(bytes, i).min(bytes.len());
        } else if bytes[i] == b'#' || (rest.starts_with(b"--") && rest.get(2).is_none_or(u8::is_ascii_whitespace)) {
            i = sql::find(bytes, i, b"\n");
        } else if rest.starts_with(b"/*") {
            i = sql::find(bytes, i + 2, b"*/");
        } else if bytes[i] == b':' && rest.get(1).is_some_and(|b| b.is_ascii_alphabetic() || *b == b'_') && (i == 0 || !(word(bytes[i - 1]) || bytes[i - 1] == b':')) {
            let end = i + 1 + rest[1..].iter().take_while(|b| word(**b)).count();
            out += &text[from..i];
            out += &literal(values.get(&text[i..end]).map(String::as_str).unwrap_or_default());
            (i, from) = (end, end);
        } else {
            i += 1;
        }
    }
    out + &text[from..]
}

/// What someone typed, as a value.
fn literal(text: &str) -> String {
    let digits = text.strip_prefix('-').unwrap_or(text);
    let number = digits.starts_with(|c: char| c.is_ascii_digit()) && digits.chars().all(|c| c.is_ascii_digit() || c == '.') && digits.matches('.').count() < 2;
    if text.is_empty() {
        "NULL".into()
    } else if number && !digits.ends_with('.') && (digits.len() == 1 || !digits.starts_with('0') || digits.starts_with("0.")) {
        text.into()
    } else {
        // Nothing in it needs escaping this way.
        format!("CONVERT(0x{} USING utf8mb4)", &super::hex(text.as_bytes())[2..])
    }
}

impl MySql {
    /// Whether both of its connections answer.
    pub async fn alive(&self) -> bool {
        for line in [&self.browse, &self.query] {
            // One that works is well.
            let Ok(mut conn) = line.conn.try_lock() else { continue };
            let Some(conn) = conn.as_mut() else { return false };
            let done = tokio::time::timeout(std::time::Duration::from_secs(5), conn.ping()).await;
            if !matches!(done, Ok(Ok(()))) {
                return false;
            }
        }
        true
    }

    /// Its own connections, as the server counts them.
    pub fn ids(&self) -> [u32; 2] {
        [&self.browse, &self.query].map(|l| l.id.load(std::sync::atomic::Ordering::SeqCst))
    }

    /// Runs statements in one transaction and answers the last that gives rows. Without `write` only what reads runs, and
    /// the server refuses the rest. `limit` is in seconds, for what only reads.
    pub async fn batch(&self, key: &str, schema: &str, text: &str, write: bool, limit: u32) -> Result<Answer> {
        let all = sql::statements(text);
        if all.is_empty() {
            return Err("There is no statement to run.".into());
        }
        if all.iter().any(|s| s.starts_with("use")) {
            return Err("Choose the database above.".into());
        }
        if !write && !all.iter().all(sql::Statement::only_reads) {
            return Err(Failure::Writes);
        }
        let parts: Vec<&str> = all.iter().map(|s| &text[s.range.clone()]).collect();
        let found = with!(self.query, |conn| async {
            let mut current = self.current.lock().await;
            // Again each time: a query of a card may have left another one.
            conn.query_drop(format!("USE {}", name(schema))).await?;
            *current = schema.into();
            drop(current);
            let limited = !write && limit > 0;
            if limited && conn.query_drop(format!("SET SESSION max_execution_time = {}", u64::from(limit) * 1000)).await.is_err() {
                // MariaDB's name for it.
                conn.query_drop(format!("SET SESSION max_statement_time = {limit}")).await?;
            }
            if write {
                conn.query_drop("SET SESSION TRANSACTION READ WRITE").await?;
                conn.query_drop("START TRANSACTION").await?;
            }
            let start = Instant::now();
            let mut shown = None;
            let (mut changed, mut last) = (0, None);
            let mut wrong = None;
            for part in &parts {
                match self.read(conn, part).await {
                    Ok((rows, _)) if rows.columns.is_empty() => {
                        changed += rows.affected.unwrap_or_default();
                        last = conn.last_insert_id().filter(|n| *n > 0).or(last);
                        shown = None;
                    }
                    Ok(found) => shown = Some(found),
                    Err(e) => {
                        wrong = Some(e);
                        break;
                    }
                }
            }
            let took = start.elapsed().as_millis() as u64;
            if write && !matches!(wrong, Some(Failure::Lost { .. })) {
                conn.query_drop(if wrong.is_some() { "ROLLBACK" } else { "COMMIT" }).await?;
            }
            let plan = if wrong.is_none() { plan(conn, parts[parts.len() - 1]).await } else { Vec::new() };
            // Whatever happened. If one of these fails the connection must not be used again.
            if !matches!(wrong, Some(Failure::Lost { .. })) {
                if limited && conn.query_drop("SET SESSION max_execution_time = 0").await.is_err() {
                    conn.query_drop("SET SESSION max_statement_time = 0").await.map_err(|e| super::lost(&e.to_string()))?;
                }
                if write {
                    conn.query_drop("SET SESSION TRANSACTION READ ONLY").await.map_err(|e| super::lost(&e.to_string()))?;
                }
            }
            match wrong {
                Some(e) => Err(e),
                None => Ok((shown, changed, last, took, plan)),
            }
        })
        .map_err(|e| match e {
            // ER_QUERY_TIMEOUT, and MariaDB's.
            Failure::Message { message } if message.ends_with("(3024)") || message.ends_with("(1969)") => {
                format!("It took more than {limit} seconds, so it was stopped. The Settings of this database say how long it may take.").into()
            }
            Failure::Message { message } if write && parts.len() > 1 => format!("{message}. Nothing was changed, but for tables that it made or altered.").into(),
            e => e,
        })?;
        let (shown, changed, last, took, plan) = found;
        let mut json = String::new();
        let rows = shown.map(|(rows, kept)| {
            let fields = |row: &Vec<super::Value>| row.iter().enumerate().map(|(i, v)| field(v, kept.binary[i], kept.numbers[i])).collect::<Vec<_>>();
            let all: Vec<_> = kept.rows.iter().map(fields).collect();
            json = export::json(&kept.names, &all);
            json.truncate(json.floor_char_boundary(WHOLE));
            self.keep(key, (rows, kept))
        });
        Ok(Answer { rows, json, changed, last, took, plan })
    }
}

/// How the server would find the rows. Nothing for what has no plan.
async fn plan(conn: &mut super::Conn, text: &str) -> Vec<String> {
    let plain = sql::statements(text);
    let first = plain.first();
    if !["select", "with", "table", "update", "delete", "insert", "replace"].iter().any(|w| first.is_some_and(|s| s.starts_with(w))) {
        return Vec::new();
    }
    if let Ok(Some(tree)) = conn.query_first::<String, _>(format!("EXPLAIN FORMAT=TREE {text}")).await {
        return tree.lines().filter(|l| !l.trim().is_empty()).map(str::to_owned).collect();
    }
    // A server without trees has a table, which reads almost the same.
    let rows: Vec<Row> = conn.query(format!("EXPLAIN {text}")).await.unwrap_or_default();
    let of = |r: &Row, column: &str| r.get_opt::<Option<String>, _>(column).and_then(|v| v.ok()).flatten().unwrap_or_default();
    let line = |r: &Row| {
        let (table, key) = (of(r, "table"), of(r, "key"));
        let way = match of(r, "type").as_str() {
            "ALL" => format!("Table scan on {table}"),
            "index" => format!("Index scan on {table} using {key}"),
            "const" | "eq_ref" | "system" => format!("Single-row index lookup on {table} using {key}"),
            "" => of(r, "Extra"),
            "range" => format!("Index range scan on {table} using {key}"),
            _ => format!("Index lookup on {table} using {key}"),
        };
        let extra = of(r, "Extra");
        let sort = if extra.contains("filesort") { ", then sort" } else if extra.contains("temporary") { ", with a temporary table" } else { "" };
        format!("-> {way}{sort}  (rows={})", of(r, "rows"))
    };
    rows.iter().map(line).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_go_where_their_names_are() {
        let values = HashMap::from([(":a".to_owned(), "12".to_owned()), (":b".to_owned(), "it's".to_owned())]);
        let bound = |text: &str| bind(text, &values);
        assert_eq!(bound("select :a, ':a', `:a`, :b -- :a\n, :c"), "select 12, ':a', `:a`, CONVERT(0x69742773 USING utf8mb4) -- :a\n, NULL");
        assert_eq!(bound("set @x := 1, @y:=2 /* :a */"), "set @x := 1, @y:=2 /* :a */");
        assert_eq!(bound("a::a 'ñ':a"), "a::a 'ñ'12");
        for (text, value) in [("-1.5", "-1.5"), ("0", "0"), ("0.5", "0.5"), ("", "NULL")] {
            assert_eq!(literal(text), value);
        }
        for text in ["007", "1.", "1.2.3", "1e5", "-", "1 or 1"] {
            assert!(literal(text).starts_with("CONVERT"), "{text}");
        }
    }
}
