//! The tables of a database as the server tells them. The card makes its diagram from this (`structure.ts`).

use super::super::Result;
use super::{Conn, name, place::RAN};
use mysql_async::{Row, prelude::{FromValue, Queryable}};
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Table {
    pub name: String,
    pub view: bool,
    /// An estimate, until `count` replaces it.
    pub rows: Option<u64>,
    /// `rows` was counted.
    pub exact: bool,
    pub collation: String,
    pub comment: String,
    pub next: Option<u64>,
    pub data: u64,
    pub index: u64,
}

#[derive(Debug, Serialize)]
pub struct Column {
    pub table: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub nullable: bool,
    pub default: Option<String>,
    pub key: bool,
    pub extra: String,
    pub comment: String,
    pub collation: Option<String>,
    pub generated: String,
}

/// One column of an index. They come together, in order.
#[derive(Debug, Serialize)]
pub struct Index {
    pub table: String,
    pub name: String,
    pub unique: bool,
    /// `None` for an expression.
    pub column: Option<String>,
    /// It has only the start of the column, or is not a plain one.
    pub partial: bool,
}

/// One column of a foreign key.
#[derive(Debug, Serialize)]
pub struct Link {
    pub table: String,
    pub name: String,
    pub column: String,
    /// `None` in the same database.
    pub schema: Option<String>,
    pub to: String,
    pub field: String,
    #[serde(rename = "onUpdate")]
    pub on_update: String,
    #[serde(rename = "onDelete")]
    pub on_delete: String,
}

#[derive(Debug, Serialize)]
pub struct Check {
    pub table: String,
    pub name: String,
    pub sql: String,
    /// MariaDB keeps it with its column, whose first name it has.
    pub inline: bool,
}

#[derive(Debug, Serialize)]
pub struct View {
    pub name: String,
    pub sql: String,
}

#[derive(Debug, Default, Serialize)]
pub struct Structure {
    pub maria: bool,
    pub collation: String,
    pub tables: Vec<Table>,
    pub columns: Vec<Column>,
    pub indexes: Vec<Index>,
    pub links: Vec<Link>,
    pub checks: Vec<Check>,
    pub views: Vec<View>,
}

/// A value of a row, or what stands for none.
fn at<T: FromValue + Default>(row: &Row, i: usize) -> T {
    row.get_opt::<Option<T>, _>(i).and_then(|v| v.ok()).flatten().unwrap_or_default()
}

fn some(row: &Row, i: usize) -> Option<String> {
    row.get_opt::<Option<String>, _>(i).and_then(|v| v.ok()).flatten()
}

fn yes(row: &Row, i: usize, word: &str) -> bool {
    some(row, i).is_some_and(|v| v.eq_ignore_ascii_case(word))
}

/// With what the server knows now, not what it knew a day ago.
pub async fn live(conn: &mut Conn) {
    // Only MySQL 8 has it.
    let _ = conn.query_drop("SET SESSION information_schema_stats_expiry = 0").await;
}

pub async fn version(conn: &mut Conn) -> Result<String> {
    Ok(conn.query_first("SELECT VERSION()").await?.unwrap_or_default())
}

pub async fn list(conn: &mut Conn, database: &str) -> Result<Vec<Table>> {
    let rows: Vec<Row> = conn
        .exec(
            "SELECT TABLE_NAME, TABLE_TYPE, TABLE_ROWS, TABLE_COLLATION, TABLE_COMMENT, AUTO_INCREMENT, DATA_LENGTH, INDEX_LENGTH \
             FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME",
            (database,),
        )
        .await?;
    let all = rows.iter().map(|r| {
        let view = some(r, 1).is_some_and(|k| k.contains("VIEW"));
        Table {
            name: at(r, 0),
            view,
            rows: r.get::<Option<u64>, _>(2).flatten(),
            exact: false,
            collation: at(r, 3),
            comment: if view { String::new() } else { at(r, 4) },
            next: r.get::<Option<u64>, _>(5).flatten(),
            data: at(r, 6),
            index: at(r, 7),
        }
    });
    Ok(all.filter(|t| t.name != RAN).collect())
}

/// Tables with more rows than this keep the server's estimate, which reads none.
const COUNTED: u64 = 100_000;

pub async fn count(conn: &mut Conn, database: &str, tables: &mut [Table]) -> Result<()> {
    let mut small: Vec<&mut Table> = tables.iter_mut().filter(|t| !t.view && t.rows.is_some_and(|n| n < COUNTED)).collect();
    for some in small.chunks_mut(40) {
        let parts: Vec<_> = some.iter().map(|t| format!("(SELECT COUNT(*) FROM {}.{})", name(database), name(&t.name))).collect();
        // One that is gone or may not be read leaves the estimates.
        let Ok(Some(row)) = conn.query_first::<Row, _>(format!("SELECT {}", parts.join(", "))).await else { continue };
        for (i, table) in some.iter_mut().enumerate() {
            table.rows = Some(at(&row, i));
            table.exact = true;
        }
    }
    Ok(())
}

pub async fn read(conn: &mut Conn, database: &str) -> Result<Structure> {
    let maria = version(conn).await?.contains("Maria");
    let told = |sql: String| if maria { sql } else { plain(&sql) };
    let collation = conn.exec_first("SELECT DEFAULT_COLLATION_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?", (database,)).await?;
    let mut tables = list(conn, database).await?;
    count(conn, database, &mut tables).await?;
    let columns: Vec<Row> = conn
        .exec(
            "SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY, EXTRA, COLUMN_COMMENT, COLLATION_NAME, \
             GENERATION_EXPRESSION FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION",
            (database,),
        )
        .await?;
    let columns = columns.iter().map(|r| Column {
        table: at(r, 0),
        name: at(r, 1),
        kind: at(r, 2),
        nullable: yes(r, 3, "YES"),
        default: some(r, 4).map(|d| if at::<String>(r, 6).contains("DEFAULT_GENERATED") { told(d) } else { d }),
        key: yes(r, 5, "PRI"),
        extra: at(r, 6),
        comment: at(r, 7),
        collation: some(r, 8),
        generated: told(at(r, 9)),
    });
    let indexes: Vec<Row> = conn
        .exec(
            "SELECT TABLE_NAME, INDEX_NAME, NON_UNIQUE, COLUMN_NAME, SUB_PART, INDEX_TYPE FROM information_schema.STATISTICS \
             WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX",
            (database,),
        )
        .await?;
    let indexes = indexes.iter().map(|r| Index {
        table: at(r, 0),
        name: at(r, 1),
        unique: at::<u64>(r, 2) == 0,
        column: some(r, 3),
        partial: r.get::<Option<u64>, _>(4).flatten().is_some() || !yes(r, 5, "BTREE"),
    });
    let links: Vec<Row> = conn
        .exec(
            "SELECT k.TABLE_NAME, k.CONSTRAINT_NAME, k.COLUMN_NAME, k.REFERENCED_TABLE_SCHEMA, k.REFERENCED_TABLE_NAME, \
             k.REFERENCED_COLUMN_NAME, r.UPDATE_RULE, r.DELETE_RULE FROM information_schema.KEY_COLUMN_USAGE k \
             JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA \
             AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND r.TABLE_NAME = k.TABLE_NAME \
             WHERE k.TABLE_SCHEMA = ? AND k.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION",
            (database,),
        )
        .await?;
    let links = links.iter().map(|r| Link {
        table: at(r, 0),
        name: at(r, 1),
        column: at(r, 2),
        schema: some(r, 3).filter(|s| !s.eq_ignore_ascii_case(database)),
        to: at(r, 4),
        field: at(r, 5),
        on_update: at(r, 6),
        on_delete: at(r, 7),
    });
    // MySQL before 8.0.16 has none. MariaDB has the table beside each, where their names repeat.
    let own = if maria {
        "SELECT TABLE_NAME, CONSTRAINT_NAME, CHECK_CLAUSE, LEVEL FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ?"
    } else {
        "SELECT t.TABLE_NAME, c.CONSTRAINT_NAME, c.CHECK_CLAUSE, '' FROM information_schema.CHECK_CONSTRAINTS c \
         JOIN information_schema.TABLE_CONSTRAINTS t ON t.CONSTRAINT_SCHEMA = c.CONSTRAINT_SCHEMA AND t.CONSTRAINT_NAME = c.CONSTRAINT_NAME \
         AND t.CONSTRAINT_TYPE = 'CHECK' WHERE c.CONSTRAINT_SCHEMA = ?"
    };
    let checks: Vec<Row> = match conn.exec(own, (database,)).await {
        Ok(checks) => checks,
        // An older MariaDB does not tell which are of a column.
        Err(_) if maria => conn
            .exec(
                "SELECT k.TABLE_NAME, k.CONSTRAINT_NAME, k.CHECK_CLAUSE, IF(c.COLUMN_NAME IS NULL, 'Table', 'Column') FROM information_schema.CHECK_CONSTRAINTS k \
                 LEFT JOIN information_schema.COLUMNS c ON c.TABLE_SCHEMA = k.CONSTRAINT_SCHEMA AND c.TABLE_NAME = k.TABLE_NAME AND c.COLUMN_NAME = k.CONSTRAINT_NAME \
                 WHERE k.CONSTRAINT_SCHEMA = ?",
                (database,),
            )
            .await
            .unwrap_or_default(),
        Err(_) => Vec::new(),
    };
    let views: Vec<Row> = conn.exec("SELECT TABLE_NAME, VIEW_DEFINITION FROM information_schema.VIEWS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME", (database,)).await?;
    Ok(Structure {
        maria,
        collation: collation.unwrap_or_default(),
        columns: columns.filter(|c| c.table != RAN).collect(),
        indexes: indexes.filter(|i| i.table != RAN).collect(),
        links: links.collect(),
        checks: checks.iter().map(|r| Check { table: at(r, 0), name: at(r, 1), sql: told(at(r, 2)), inline: at::<String>(r, 3) == "Column" }).collect(),
        views: views.iter().map(|r| View { name: at(r, 0), sql: at(r, 1) }).collect(),
        tables,
    })
}

/// An expression as it can be written again: MySQL tells it as if it were inside of a text.
pub fn plain(sql: &str) -> String {
    let mut out = String::with_capacity(sql.len());
    let mut all = sql.chars();
    while let Some(c) = all.next() {
        out.push(if c == '\\' { all.next().unwrap_or(c) } else { c });
    }
    out
}

/// The statement that makes a table or view, without who made it.
pub async fn create(conn: &mut Conn, what: &str, database: &str, of: &str) -> Result<String> {
    let row: Option<Row> = conn.query_first(format!("SHOW CREATE {what} {}.{}", name(database), name(of))).await?;
    // A trigger or a routine has its mode before its text.
    let place = if matches!(what, "TABLE" | "VIEW") { 1 } else { 2 };
    let text = row.as_ref().and_then(|r| some(r, place));
    text.map(|t| anyone(&t)).ok_or_else(|| format!("This user may not see how {of} was made.").into())
}

/// Another server may not have the user that something was made by.
pub fn anyone(sql: &str) -> String {
    let Some(from) = sql.find(" DEFINER=") else { return sql.into() };
    let mut quoted = false;
    let rest = &sql[from + 1..];
    let end = rest.char_indices().find(|(_, c)| {
        quoted ^= *c == '`';
        !quoted && *c == ' '
    });
    let end = end.map_or(rest.len(), |(i, _)| i);
    // Only what is before the name can have it.
    if sql[..from].contains('(') { sql.into() } else { format!("{}{}", &sql[..from], &rest[end..]) }
}

/// Names, those that others need first. What needs each other stays as it was.
pub fn ordered(names: &[String], needs: impl Fn(&str, &str) -> bool) -> Vec<String> {
    let mut left = names.to_vec();
    let mut done = Vec::new();
    while !left.is_empty() {
        let free = left.iter().position(|a| left.iter().all(|b| a == b || !needs(a, b))).unwrap_or(0);
        done.push(left.remove(free));
    }
    done
}

/// Functions, procedures and triggers, in the order to make them: what each is, its name and its statement.
pub async fn routines(conn: &mut Conn, database: &str) -> Result<Vec<(String, String, String)>> {
    let mut all: Vec<(String, String)> = conn
        .exec("SELECT ROUTINE_TYPE, ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? ORDER BY ROUTINE_TYPE, ROUTINE_NAME", (database,))
        .await?;
    all.retain(|(kind, _)| matches!(kind.as_str(), "FUNCTION" | "PROCEDURE"));
    let triggers: Vec<String> = conn.exec("SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? ORDER BY EVENT_OBJECT_TABLE, ACTION_ORDER", (database,)).await?;
    all.extend(triggers.into_iter().map(|t| ("TRIGGER".to_owned(), t)));
    let mut out = Vec::new();
    for (kind, routine) in all {
        let made = create(conn, &kind, database, &routine).await?.replace(&format!("{}.", name(database)), "");
        out.push((kind, routine, made));
    }
    Ok(out)
}

/// Statements that make all of a database: its tables, in an order that works, its routines and triggers, and its views.
pub async fn schema(conn: &mut Conn, database: &str) -> Result<Vec<String>> {
    let all = list(conn, database).await?;
    let names: Vec<String> = all.iter().filter(|t| !t.view).map(|t| t.name.clone()).collect();
    let mut made = std::collections::HashMap::new();
    for table in &names {
        made.insert(table.clone(), uncounted(&create(conn, "TABLE", database, table).await?));
    }
    let refers = |a: &str, b: &str| made[a].contains(&format!("REFERENCES {} ", name(b)));
    let sorted = ordered(&names, refers);
    let circle = sorted.iter().enumerate().any(|(i, a)| sorted[i + 1..].iter().any(|b| refers(a, b)));
    let mut out = Vec::new();
    if circle {
        out.push("SET FOREIGN_KEY_CHECKS = 0".to_owned());
    }
    out.extend(sorted.iter().map(|t| made[t].clone()));
    if circle {
        out.push("SET FOREIGN_KEY_CHECKS = 1".to_owned());
    }
    out.extend(routines(conn, database).await?.into_iter().map(|(_, _, made)| made));
    out.extend(views(conn, database, &all).await?);
    Ok(out)
}

pub async fn views(conn: &mut Conn, database: &str, all: &[Table]) -> Result<Vec<String>> {
    let names: Vec<String> = all.iter().filter(|t| t.view).map(|t| t.name.clone()).collect();
    let mut made = std::collections::HashMap::new();
    let own = format!("{}.", name(database));
    for view in &names {
        // Without the database's name, so that it reads the tables of the one it is loaded into.
        made.insert(view.clone(), create(conn, "VIEW", database, view).await?.replace(&own, ""));
    }
    let sorted = ordered(&names, |a, b| made[a].split_once(" AS ").is_some_and(|(_, sql)| sql.contains(&name(b))));
    Ok(sorted.iter().map(|v| made[v].clone()).collect())
}

/// Where a table's numbers are is no part of how it is made.
fn uncounted(sql: &str) -> String {
    let Some(end) = sql.rfind("\n)") else { return sql.into() };
    let (body, tail) = sql.split_at(end);
    let words: Vec<_> = tail.split(' ').filter(|w| !w.starts_with("AUTO_INCREMENT=")).collect();
    format!("{body}{}", words.join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaves_out_who_made_it_and_where_it_counts() {
        assert_eq!(anyone("CREATE ALGORITHM=UNDEFINED DEFINER=`a b`@`%` SQL SECURITY DEFINER VIEW `v` AS select 1"), "CREATE ALGORITHM=UNDEFINED SQL SECURITY DEFINER VIEW `v` AS select 1");
        assert_eq!(anyone("CREATE TABLE `t` (\n  `a` int DEFAULT ' DEFINER=x y'\n)"), "CREATE TABLE `t` (\n  `a` int DEFAULT ' DEFINER=x y'\n)");
        assert_eq!(uncounted("CREATE TABLE `t` (\n  `a` int\n) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4"), "CREATE TABLE `t` (\n  `a` int\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    }

    #[test]
    fn expressions_read_as_they_were_written() {
        assert_eq!(plain(r"(`s` <> _latin1\'x\\\'y\\\\z\')"), r"(`s` <> _latin1'x\'y\\z')");
    }

    #[test]
    fn what_others_need_goes_first() {
        let names = ["a", "b", "c"].map(String::from);
        assert_eq!(ordered(&names, |x, y| (x, y) == ("a", "b") || (x, y) == ("b", "c")), ["c", "b", "a"]);
        assert_eq!(ordered(&names, |x, y| x != y), ["a", "b", "c"]);
    }
}
