//! What a database is made of, as SQLite tells it. The card makes its diagram of this (app/client/database/sqlite/schema.ts).

use super::file::{has, told};
use crate::db::Result;
use rusqlite::{Connection, Row};
use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Column {
    name: String,
    #[serde(rename = "type")]
    kind: String,
    required: bool,
    default: Option<String>,
    /// Its place in the key, from 1. 0 is out of it.
    key: i64,
    /// Worked out from others.
    generated: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reference {
    /// Those of the same number are one, of several columns.
    id: i64,
    from: String,
    table: String,
    /// Nothing for the key of that table.
    to: Option<String>,
    on_update: String,
    on_delete: String,
}

#[derive(Debug, Serialize)]
pub struct Index {
    name: String,
    unique: bool,
    /// `c` for one that was made by itself, `u` by `UNIQUE` in the table, `pk` by its key.
    origin: String,
    partial: bool,
    /// Nothing for an expression.
    columns: Vec<Option<String>>,
    sql: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Table {
    pub name: String,
    sql: String,
    /// Made by a module, as full text search does.
    module: bool,
    strict: bool,
    without_rowid: bool,
    columns: Vec<Column>,
    references: Vec<Reference>,
    indexes: Vec<Index>,
}

#[derive(Debug, Serialize)]
pub struct View {
    pub name: String,
    pub sql: String,
    columns: Vec<Column>,
}

#[derive(Debug, Serialize)]
pub struct Trigger {
    name: String,
    table: String,
    sql: String,
}

#[derive(Debug, Default, Serialize)]
pub struct Schema {
    pub tables: Vec<Table>,
    pub views: Vec<View>,
    triggers: Vec<Trigger>,
}

fn all<T>(db: &Connection, sql: &str, name: &str, get: impl FnMut(&Row) -> rusqlite::Result<T>) -> rusqlite::Result<Vec<T>> {
    db.prepare(sql)?.query_map([name], get)?.collect()
}

fn columns(db: &Connection, name: &str) -> rusqlite::Result<Vec<Column>> {
    all(db, "SELECT name, type, \"notnull\", dflt_value, pk, hidden FROM pragma_table_xinfo(?1) WHERE hidden <> 1", name, |r| {
        Ok(Column { name: r.get(0)?, kind: r.get(1)?, required: r.get(2)?, default: r.get(3)?, key: r.get(4)?, generated: r.get::<_, i64>(5)? > 1 })
    })
}

pub fn read(db: &Connection) -> Result<Schema> {
    let read = || -> rusqlite::Result<Schema> {
        let mut found = Schema::default();
        let own = "s.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND s.name <> 'migrations'";
        let sql = format!("SELECT s.name, s.sql, l.type, l.wr, l.strict FROM sqlite_schema s JOIN pragma_table_list l ON l.schema = 'main' AND l.name = s.name WHERE s.type = ?1 AND l.type IN ('table', 'virtual') AND {own} ORDER BY s.rowid");
        for mut table in all(db, &sql, "table", |r| {
            let module = r.get::<_, String>(2)? == "virtual";
            Ok(Table { name: r.get(0)?, sql: r.get(1)?, module, without_rowid: r.get(3)?, strict: r.get(4)?, columns: vec![], references: vec![], indexes: vec![] })
        })? {
            // The module may not be here.
            table.columns = columns(db, &table.name).or_else(|e| if table.module { Ok(vec![]) } else { Err(e) })?;
            table.references = all(db, "SELECT id, \"from\", \"table\", \"to\", on_update, on_delete FROM pragma_foreign_key_list(?1) ORDER BY id, seq", &table.name, |r| {
                Ok(Reference { id: r.get(0)?, from: r.get(1)?, table: r.get(2)?, to: r.get(3)?, on_update: r.get(4)?, on_delete: r.get(5)? })
            })?;
            table.indexes = all(db, "SELECT i.name, i.\"unique\", i.origin, i.partial, s.sql FROM pragma_index_list(?1) i JOIN sqlite_schema s ON s.name = i.name ORDER BY s.rowid", &table.name, |r| {
                Ok(Index { name: r.get(0)?, unique: r.get(1)?, origin: r.get(2)?, partial: r.get(3)?, sql: r.get(4)?, columns: vec![] })
            })?;
            for index in &mut table.indexes {
                index.columns = all(db, "SELECT name FROM pragma_index_info(?1) ORDER BY seqno", &index.name, |r| r.get(0))?;
            }
            found.tables.push(table);
        }
        found.views = all(db, "SELECT name, sql FROM sqlite_schema WHERE type = ?1 ORDER BY rowid", "view", |r| Ok(View { name: r.get(0)?, sql: r.get(1)?, columns: vec![] }))?;
        for view in &mut found.views {
            // It may read something that is gone, which its rows then tell.
            view.columns = columns(db, &view.name).unwrap_or_default();
        }
        found.triggers = all(db, "SELECT name, tbl_name, sql FROM sqlite_schema WHERE type = ?1 ORDER BY rowid", "trigger", |r| Ok(Trigger { name: r.get(0)?, table: r.get(1)?, sql: r.get(2)? }))?;
        Ok(found)
    };
    read().map_err(told)
}

/// What makes the same tables in an empty database, as each thing was written.
pub fn source(db: &Connection) -> Result<String> {
    let sql = "SELECT s.sql FROM sqlite_schema s LEFT JOIN pragma_table_list l ON l.schema = 'main' AND l.name = s.name AND s.type = 'table' \
        WHERE s.sql IS NOT NULL AND s.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND s.name <> 'migrations' AND coalesce(l.type, '') <> 'shadow' \
        ORDER BY CASE s.type WHEN ?1 THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END, s.rowid";
    let parts = all(db, sql, "table", |r| r.get::<_, String>(0)).map_err(told)?;
    Ok(parts.iter().map(|p| format!("{p};\n")).collect::<Vec<_>>().join("\n"))
}

/// The same for two databases with the same tables, whatever the order and the spaces.
pub fn mark(db: &Connection) -> Result<Vec<String>> {
    let sql = "SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name <> ?1 AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'";
    let mut parts: Vec<_> = all(db, sql, "migrations", |r| r.get::<_, String>(0)).map_err(told)?.iter().map(|p| p.split_whitespace().collect::<Vec<_>>().join(" ")).collect();
    parts.sort();
    Ok(parts)
}

/// The migrations that ran, with when.
pub fn ran(db: &Connection) -> Result<Vec<(String, i64)>> {
    if !has(db, "migrations")? {
        return Ok(vec![]);
    }
    // Another tool may have a table with this name and other columns.
    let ours = all(db, "SELECT name FROM pragma_table_info(?1)", "migrations", |r| r.get::<_, String>(0)).map_err(told)?;
    if ours != ["name", "at"] {
        return Ok(vec![]);
    }
    all(db, "SELECT name, coalesce(unixepoch(at), 0) * 1000 FROM migrations WHERE ?1 = ?1 ORDER BY name", "", |r| Ok((r.get(0)?, r.get(1)?))).map_err(told)
}
