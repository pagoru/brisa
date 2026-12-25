use super::service::{Ask, General, Service};
use crate::db::{Failure, Result};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
};

struct Lab {
    root: PathBuf,
}

impl Lab {
    fn new(name: &str) -> Self {
        let root = std::env::temp_dir().join(format!("brisa-sqlite-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("project")).unwrap();
        Self { root: root.canonicalize().unwrap() }
    }

    fn at(&self, path: &str) -> PathBuf {
        self.root.join("project").join(path)
    }

    fn write(&self, path: &str, text: &str) {
        fs::create_dir_all(self.at(path).parent().unwrap()).unwrap();
        fs::write(self.at(path), text).unwrap();
    }

    fn read(&self, path: &str) -> String {
        fs::read_to_string(self.at(path)).unwrap_or_default()
    }

    fn sql(&self, path: &str, sql: &str) {
        fs::create_dir_all(self.at(path).parent().unwrap()).unwrap();
        Connection::open(self.at(path)).unwrap().execute_batch(sql).unwrap();
    }

    fn get(&self, path: &str, sql: &str) -> i64 {
        Connection::open(self.at(path)).unwrap().query_row(sql, [], |r| r.get(0)).unwrap()
    }

    fn ask(&self, key: &str, method: &str, args: Value) -> Result<Value> {
        let general = General { before: true, daily: false, keep: 20 };
        let ask = if args.is_null() { json!({ "method": method }) } else { json!({ "method": method, "args": args }) };
        let ask: Ask = serde_json::from_value(ask).unwrap();
        Service::new(self.root.join("project").to_str().unwrap(), self.root.join("state"), general).ask(key, ask)
    }

    #[track_caller]
    fn ok(&self, key: &str, method: &str, args: Value) -> Value {
        self.ask(key, method, args).unwrap_or_else(|e| panic!("{method}: {e:?}"))
    }

    #[track_caller]
    fn fails(&self, key: &str, method: &str, args: Value, with: &str) {
        match self.ask(key, method, args) {
            Err(Failure::Message { message }) => assert!(message.contains(with), "{message}"),
            other => panic!("{method}: {other:?}"),
        }
    }

    /// A project with two tables, made by its migrations.
    fn shop(name: &str) -> Self {
        let lab = Self::new(name);
        lab.write("deno.json", "{}");
        lab.write("db/migrations/2026-01-01--001--first.sql", "CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE) STRICT;");
        lab.write(
            "db/migrations/2026-01-02--001--orders.sql",
            "CREATE TABLE orders (id INTEGER PRIMARY KEY, \"user\" INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE, total REAL) STRICT;\nCREATE INDEX orders_user ON orders (\"user\");",
        );
        lab.ok("none", "ready", json!({ "paths": {}, "options": {}, "create": "db/app.db" }));
        lab.sql("db/app.db", "INSERT INTO users VALUES (1, 'ana@a.com'), (2, 'bo@a.com'); INSERT INTO orders VALUES (1, 1, 19), (2, 1, 28.5), (3, 2, NULL)");
        lab
    }
}

impl Drop for Lab {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

const DB: &str = "db/app.db";

fn page(table: &str, filter: &str) -> Value {
    json!({ "page": { "table": table, "where": filter, "order": "", "offset": 0 } })
}

fn query(text: &str, write: bool) -> Value {
    json!({ "text": text, "values": {}, "write": write })
}

fn all_files(folder: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    let mut out = vec![];
    for e in fs::read_dir(folder).unwrap().flatten() {
        if e.path().is_dir() { out.extend(all_files(&e.path())) } else { out.push((e.path(), fs::read(e.path()).unwrap())) }
    }
    out.sort();
    out
}

#[test]
fn looking_changes_nothing() {
    let lab = Lab::new("look");
    lab.sql("data.sqlite", "CREATE TABLE a (id INTEGER PRIMARY KEY, name); INSERT INTO a VALUES (1, 'x')");
    lab.write("migrations/2026-01-01--001--first.sql", "CREATE TABLE b (id INTEGER PRIMARY KEY)");
    let before = all_files(&lab.at("."));
    let list = lab.ok("none", "databases", Value::Null);
    assert_eq!(list["all"][0]["id"], "data.sqlite");
    assert_eq!(list["all"][0]["loose"], true);
    lab.ok("none", "find", Value::Null);
    let shown = lab.ok("data.sqlite", "project", Value::Null);
    assert_eq!((&shown["loose"], &shown["schema"]["tables"][0]["name"]), (&json!(true), &json!("a")));
    assert_eq!(lab.ok("data.sqlite", "tables", Value::Null)["counts"], json!({ "a": 1 }));
    assert_eq!(lab.ok("data.sqlite", "rows", page("a", ""))["rows"][0]["values"]["name"], "x");
    lab.ok("data.sqlite", "run", query("SELECT * FROM a", false));
    lab.ok("data.sqlite", "test", Value::Null);
    lab.ok("data.sqlite", "setup", json!({ "paths": {} }));
    lab.ok("data.sqlite", "names", json!({ "table": "a" }));
    lab.ok("data.sqlite", "stamp", Value::Null);
    assert!(before == all_files(&lab.at(".")));
}

#[test]
fn a_new_database_runs_its_migrations() {
    let lab = Lab::shop("new");
    let shown = lab.ok(DB, "project", Value::Null);
    assert_eq!(shown["schema"]["tables"].as_array().unwrap().len(), 2, "{shown}");
    assert!(shown["migrations"].as_array().unwrap().iter().all(|m| m["at"].is_number()));
    assert_eq!((&shown["loose"], &shown["main"]), (&json!(false), &json!(false)));
    assert!(lab.read("db/.gitignore").contains("app.db"));
    lab.fails("none", "ready", json!({ "paths": {}, "options": {}, "create": DB }), "already exists");
    lab.fails("none", "ready", json!({ "paths": {}, "options": {}, "create": "../out.db" }), "inside the project");
}

#[test]
fn apply_and_undo() {
    let lab = Lab::shop("apply");
    let code = "ALTER TABLE users ADD COLUMN name TEXT;";
    let apply = |name: &str, code: &str| json!({ "name": name, "code": code, "places": { "users": [10.0, 20.0] } });
    lab.ok(DB, "apply", apply("2026-02-01--001--name", code));
    assert_eq!(lab.read("db/migrations/2026-02-01--001--name.sql"), code);
    assert_eq!(lab.get(DB, "SELECT count(name) + 5 FROM users"), 5);
    assert_eq!(lab.get(DB, "SELECT count(*) FROM migrations"), 3);
    assert!(lab.at("db/mod.ts").exists());
    assert_eq!(lab.ok(DB, "project", Value::Null)["undo"], true);
    // One that fails leaves nothing.
    let before = lab.read("db/diagram.json");
    lab.fails(DB, "apply", apply("2026-02-02--001--bad", "CREATE TABLE t (id); SELECT nope;"), "nope");
    lab.fails(DB, "apply", apply("2026-02-02--001--bad", "DELETE FROM users"), "refer to nothing");
    lab.fails(DB, "apply", apply("2025-02-02--001--old", "CREATE TABLE t (id)"), "come after");
    assert!(!lab.at("db/migrations/2026-02-02--001--bad.sql").exists());
    assert_eq!((lab.get(DB, "SELECT count(*) FROM users"), lab.get(DB, "SELECT count(*) FROM sqlite_schema WHERE name = 't'")), (2, 0));
    assert_eq!(before, lab.read("db/diagram.json"));
    lab.ok(DB, "undo", Value::Null);
    assert!(!lab.at("db/migrations/2026-02-01--001--name.sql").exists());
    assert_eq!(lab.get(DB, "SELECT count(*) FROM migrations"), 2);
    assert_eq!(lab.get(DB, "SELECT count(*) FROM orders"), 3);
    lab.fails(DB, "undo", Value::Null, "nothing to undo");
}

#[test]
fn the_code_of_a_mysql_database_is_not_for_sqlite() {
    let lab = Lab::new("mysql");
    lab.write("db/migrations/2026-01-01--001--first.sql", "CREATE TABLE users (id INT NOT NULL AUTO_INCREMENT, PRIMARY KEY (id));");
    lab.write("db/mod.ts", "import mysql from \"npm:mysql2@^3/promise\";");
    let project = super::project::Project { root: lab.root.join("project"), dir: lab.root.join("state") };
    let found = project.scan();
    assert!(found.migrations.is_empty() && found.app.is_empty());
    assert_eq!(project.paths(&found).app, "db/sqlite/mod.ts");
}

#[test]
fn sql_of_a_project_stays_in_its_file() {
    let lab = Lab::shop("guard");
    let other = lab.root.join("other.db");
    Connection::open(&other).unwrap().execute_batch("CREATE TABLE secret (a)").unwrap();
    let other = other.display();
    for sql in [
        format!("ATTACH '{other}' AS o"),
        format!("VACUUM INTO '{}'", lab.root.join("copy.db").display()),
        "SELECT load_extension('x')".into(),
        "COMMIT".into(),
        "ROLLBACK; CREATE TABLE t (id)".into(),
        "PRAGMA writable_schema = 1".into(),
    ] {
        for write in [false, true] {
            assert!(lab.ask(DB, "run", query(&sql, write)).is_err(), "{sql}");
        }
        assert!(lab.ask(DB, "apply", json!({ "name": "2026-03-01--001--x", "code": sql, "places": {} })).is_err(), "{sql}");
    }
    assert!(lab.ask(DB, "rows", page("users", "load_extension('x')")).is_err());
    assert!(!lab.root.join("copy.db").exists());
    assert_eq!(lab.get(DB, "SELECT count(*) FROM migrations"), 2);
    lab.fails(DB, "paths", json!({ "paths": { "migrations": "../elsewhere" } }), "");
}

#[test]
fn rows() {
    let lab = Lab::shop("rows");
    let found = lab.ok(DB, "rows", page("orders", "total > 1 -- all"));
    assert_eq!(found["rows"][0], json!({ "key": "[2]", "values": { "id": "2", "user": "1", "total": "28.5" } }));
    assert_eq!(found["fixed"], Value::Null);
    lab.fails(DB, "rows", page("orders", "1; DELETE FROM users"), "syntax error");
    let change = |before: Value, value: Value| json!({ "table": "orders", "changes": [{ "key": "[2]", "cells": [{ "column": "total", "value": value, "before": before }] }] });
    lab.ok(DB, "save", change(json!("28.5"), json!("30")));
    assert_eq!(lab.get(DB, "SELECT total = 30 FROM orders WHERE id = 2"), 1);
    lab.fails(DB, "save", change(json!("28.5"), json!("31")), "Another program changed");
    lab.ok(DB, "save", change(json!("30"), Value::Null));
    assert_eq!(lab.ok(DB, "insert", json!({ "table": "users", "cells": { "email": "cy@a.com" } })), "[3]");
    lab.fails(DB, "insert", json!({ "table": "users", "cells": { "email": "cy@a.com" } }), "UNIQUE");
    let many = json!({ "table": "users", "rows": [{ "email": "cy@a.com" }, { "email": "d" }, { "email": "e" }, { "email": "f" }], "want": 2 });
    assert_eq!(lab.ok(DB, "fill", many), 2);
    let one = json!({ "table": "users", "key": "[1]" });
    assert_eq!(lab.ok(DB, "tryDelete", one.clone()), json!({ "stopped": false, "gone": { "orders": 2 }, "changed": {} }));
    assert_eq!(lab.get(DB, "SELECT count(*) FROM orders"), 3);
    lab.ok(DB, "delete", one);
    assert_eq!(lab.get(DB, "SELECT count(*) FROM orders"), 1);
    assert_eq!(lab.ok(DB, "names", json!({ "table": "users" }))[0], json!({ "id": "5", "name": "e" }));
    let asked = json!({ "asked": [{ "id": "a", "table": "users", "where": "email NOT LIKE '%@%'", "value": "email" }] });
    assert_eq!(lab.ok(DB, "probe", asked)["a"], json!({ "rows": 4, "found": 2, "values": ["d", "e"], "at": ["id = 4", "id = 5"] }));
}

#[test]
fn odd_rows() {
    let lab = Lab::new("odd");
    lab.sql(
        "odd.db",
        "CREATE TABLE plain (rowid, \"a b\"); INSERT INTO plain VALUES ('x', 7), ('y', x'00ff');
         CREATE TABLE pair (a TEXT, b INTEGER, n, PRIMARY KEY (a, b)) WITHOUT ROWID; INSERT INTO pair VALUES ('k', 1, NULL);
         CREATE TABLE blob (id BLOB PRIMARY KEY, t); INSERT INTO blob VALUES (x'0a0b', 'long' || hex(zeroblob(50000)));
         CREATE VIEW v AS SELECT * FROM pair; CREATE VIRTUAL TABLE f USING fts5(t);",
    );
    let first = |t: &str| lab.ok("odd.db", "rows", page(t, ""));
    assert_eq!(first("plain")["rows"][1]["values"]["a b"], json!({ "text": "0x00ff", "size": 2, "binary": true }));
    assert_eq!(first("plain")["rows"][0]["key"], "[1]");
    assert_eq!(first("pair")["rows"][0]["key"], "[\"k\",1]");
    assert_eq!(first("v")["fixed"], "This only reads other tables");
    let blob = first("blob");
    assert_eq!(blob["rows"][0]["values"]["t"]["size"], 100_004);
    let key = blob["rows"][0]["key"].clone();
    lab.ok("odd.db", "delete", json!({ "table": "blob", "key": key }));
    assert_eq!(lab.get("odd.db", "SELECT count(*) FROM blob"), 0);
    let change = |c: &str, v: &str| json!({ "table": "plain", "changes": [{ "key": "[1]", "cells": [{ "column": c, "value": v, "before": "7" }] }] });
    lab.ok("odd.db", "save", change("a b", "8"));
    assert_eq!(lab.get("odd.db", "SELECT count(*) FROM plain WHERE typeof(\"a b\") = 'integer'"), 1);
    assert_eq!(lab.ok("odd.db", "insert", json!({ "table": "pair", "cells": { "a": "z", "b": "2" } })), "[\"z\",2]");
    assert_eq!(lab.ok("odd.db", "tryDelete", json!({ "table": "pair", "key": "[\"z\",2]" }))["gone"], json!({}));
    lab.ok("odd.db", "clear", Value::Null);
    assert_eq!(lab.get("odd.db", "SELECT count(*) FROM sqlite_schema"), 0);
}

#[test]
fn queries() {
    let lab = Lab::shop("queries");
    let args = json!({ "text": "SELECT o.id, u.email, o.total FROM orders o JOIN users u ON u.id = o.user WHERE u.id = :id ORDER BY 1", "values": { ":id": "1" }, "write": false });
    let found = lab.ok(DB, "run", args);
    assert_eq!(found["rows"]["rows"], json!([["1", "ana@a.com", "19"], ["2", "ana@a.com", "28.5"]]));
    assert_eq!(found["rows"]["columns"][2]["number"], true);
    assert_eq!(found["used"], json!({ "orders": "read", "users": "read" }));
    assert!(!found["plan"].as_array().unwrap().is_empty());
    let json: Value = serde_json::from_str(found["json"].as_str().unwrap()).unwrap();
    assert_eq!(json[1], json!({ "id": 2, "email": "ana@a.com", "total": 28.5 }));
    let change = "SELECT 1; UPDATE orders SET total = 1; DELETE FROM orders WHERE id = 3;";
    assert!(matches!(lab.ask(DB, "run", query(change, false)), Err(Failure::Writes)));
    assert!(matches!(lab.ask(DB, "run", query("PRAGMA user_version = 4", false)), Err(Failure::Writes)));
    assert_eq!(lab.ok(DB, "run", query("PRAGMA table_info(users)", false))["rows"]["rows"].as_array().unwrap().len(), 2);
    assert_eq!(lab.ok(DB, "run", query(change, true))["changed"], 4);
    assert!(lab.ask(DB, "run", query("DELETE FROM orders; SELECT nope", true)).is_err());
    assert_eq!(lab.get(DB, "SELECT count(*) FROM orders"), 2);
    lab.fails(DB, "run", query("-- nothing", false), "no statement");
    // All rows are changed, also when it answers more of them than are shown.
    lab.ok(DB, "run", query("CREATE TABLE n (n)", true));
    let many = "WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 1500) INSERT INTO n SELECT n FROM c RETURNING n";
    assert_eq!(lab.ok(DB, "run", query(many, true))["rows"]["more"], true);
    assert_eq!(lab.get(DB, "SELECT count(*) FROM n"), 1500);
}

#[test]
fn a_query_stops() {
    let lab = Lab::shop("stop");
    std::thread::scope(|s| {
        let run = s.spawn(|| lab.ask(DB, "run", query("WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM c) SELECT count(*) FROM c", false)));
        while !run.is_finished() {
            std::thread::sleep(std::time::Duration::from_millis(50));
            lab.ok(DB, "stop", Value::Null);
        }
        assert!(matches!(run.join().unwrap(), Err(Failure::Cancelled)));
    });
}

#[test]
fn pending_migrations() {
    let lab = Lab::shop("pending");
    lab.write("db/migrations/2026-03-01--001--a.sql", "CREATE TABLE a (id INTEGER PRIMARY KEY)");
    lab.write("db/migrations/2026-03-02--001--b.sql", "CREATE TABLE b (id INTEGER PRIMARY KEY)");
    let shown = lab.ok(DB, "project", Value::Null);
    assert_eq!(shown["schema"]["tables"].as_array().unwrap().len(), 4);
    assert_eq!(shown["migrations"][2]["at"], Value::Null);
    lab.fails(DB, "insert", json!({ "table": "users", "cells": {} }), "pending");
    lab.ok(DB, "migrate", json!({ "upTo": "2026-03-01--001--a" }));
    assert_eq!(lab.ok(DB, "project", Value::Null)["migrations"][3]["at"], Value::Null);
    lab.write("db/migrations/2026-03-02--001--b.sql", "CREATE TABLE");
    assert_ne!(lab.ok(DB, "project", Value::Null)["error"], "");
    lab.fails(DB, "migrate", json!({ "upTo": null }), "2026-03-02--001--b: ");
    fs::remove_file(lab.at("db/migrations/2026-03-02--001--b.sql")).unwrap();
    fs::remove_file(lab.at("db/migrations/2026-03-01--001--a.sql")).unwrap();
    assert_eq!(lab.ok(DB, "project", Value::Null)["others"][0]["name"], "2026-03-01--001--a");
}

#[test]
fn copies() {
    let lab = Lab::shop("copies");
    let copy = lab.ok(DB, "copy", json!({ "backup": null }));
    let copy = copy.as_str().unwrap();
    lab.ok(copy, "apply", json!({ "name": "2026-04-01--001--c", "code": "CREATE TABLE c (id INTEGER PRIMARY KEY);", "places": {} }));
    assert!(!lab.at("db/migrations/2026-04-01--001--c.sql").exists());
    let shown = lab.ok(copy, "project", Value::Null);
    assert_eq!((&shown["ahead"], &shown["copy"]), (&json!(true), &json!(DB)));
    assert_eq!(lab.ok(copy, "keep", Value::Null), DB);
    assert_eq!(lab.ok(DB, "project", Value::Null)["migrations"][2]["at"], Value::Null);
    lab.write("db/migrations/2026-05-01--001--d.sql", "CREATE TABLE d (id)");
    lab.fails(copy, "keep", Value::Null, "changed in the project");
    lab.ok(copy, "forget", Value::Null);
    lab.fails(copy, "project", Value::Null, "deleted");
}

#[test]
fn backups() {
    let lab = Lab::shop("backups");
    lab.ok(DB, "snapshot", Value::Null);
    let list = lab.ok(DB, "backups", Value::Null);
    assert_eq!((&list[0]["rows"], &list[0]["since"], &list[0]["why"]), (&json!(5), &json!(0), &json!("By hand")));
    lab.ok(DB, "empty", Value::Null);
    assert_eq!(lab.get(DB, "SELECT count(*) FROM users"), 0);
    assert_eq!(lab.get(DB, "SELECT count(*) FROM migrations"), 2);
    let list = lab.ok(DB, "backups", Value::Null);
    let name = &list[1]["name"];
    assert_eq!((list.as_array().unwrap().len(), &list[1]["since"]), (2, &json!(5)));
    // Also while the app has it open.
    let app = Connection::open(lab.at(DB)).unwrap();
    lab.ok(DB, "return", json!({ "name": name }));
    assert_eq!(app.query_row("SELECT count(*) FROM users", [], |r| r.get::<_, i64>(0)).unwrap(), 2);
    let copy = lab.ok(DB, "copy", json!({ "backup": name }));
    assert_eq!(lab.ok(copy.as_str().unwrap(), "tables", Value::Null)["counts"]["users"], 2);
    lab.ok(DB, "drop", json!({ "name": name }));
    lab.fails(DB, "drop", json!({ "name": "../app.db" }), "not there");
    lab.ok(DB, "clear", Value::Null);
    let shown = lab.ok(DB, "project", Value::Null);
    assert_eq!((&shown["loose"], &shown["migrations"][0]["at"]), (&json!(false), &Value::Null));
    lab.ok(DB, "migrate", json!({ "upTo": null }));
    assert_eq!(lab.ok(DB, "test", Value::Null)["same"], true);
}

#[test]
fn a_moved_database_keeps_its_backups() {
    let lab = Lab::shop("moved");
    lab.ok(DB, "snapshot", Value::Null);
    lab.ok(DB, "move", json!({ "to": "data/shop.db" }));
    let list = lab.ok("data/shop.db", "backups", Value::Null);
    assert_eq!((list.as_array().unwrap().len(), &list[0]["since"]), (1, &json!(0)));
    lab.sql("data/shop.db", "DELETE FROM users");
    lab.ok("data/shop.db", "return", json!({ "name": list[0]["name"] }));
    assert_eq!(lab.get("data/shop.db", "SELECT count(*) FROM users"), 2);
}

#[test]
fn a_deleted_database_is_backed_up() {
    let lab = Lab::new("deleted");
    lab.sql("other.db", "CREATE TABLE a (n); INSERT INTO a VALUES (1)");
    lab.ok("other.db", "removeFile", Value::Null);
    assert!(!lab.at("other.db").exists());
    let left: Vec<_> = fs::read_dir(lab.at("backups")).unwrap().flatten().filter(|e| e.path().extension().is_some_and(|x| x == "db")).collect();
    assert_eq!(left.len(), 1);
    assert_eq!(Connection::open(left[0].path()).unwrap().query_row("SELECT count(*) FROM a", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
}

#[test]
fn typed_values_stay_as_they_are() {
    let lab = Lab::new("typed");
    lab.sql("app.db", "CREATE TABLE a (code TEXT, n INTEGER, any); INSERT INTO a VALUES ('08001', 5, 7), ('8001', 6, 1.5), ('+34600', 12, 0), ('nan', 0, 0)");
    let found = |sql: &str, value: &str| lab.ok("app.db", "run", json!({ "text": sql, "values": { ":v": value }, "write": false }))["rows"]["rows"].as_array().unwrap().len();
    for (value, n) in [("08001", 1), ("+34600", 1), ("nan", 1), ("8001", 1), ("8001.0", 0)] {
        assert_eq!(found("SELECT * FROM a WHERE code = :v", value), n, "{value}");
    }
    assert_eq!(found("SELECT * FROM a WHERE n + 1 > :v", "9"), 1);
    assert_eq!(found("SELECT * FROM a WHERE any * 2 = :v", "3.0"), 1);
    assert_eq!(found("SELECT typeof(:v) WHERE typeof(:v) = 'text'", "123456789012345678901234567890"), 1);
}

#[test]
fn what_cannot_be_read_is_not_written_over() {
    let lab = Lab::shop("unread");
    let latin = b"# caf\xe9\r\nbuild\r\n";
    fs::create_dir_all(lab.at("data")).unwrap();
    fs::write(lab.at("data/.gitignore"), latin).unwrap();
    lab.fails("none", "ready", json!({ "paths": {}, "options": {}, "create": "data/new.db" }), "UTF-8");
    assert_eq!(fs::read(lab.at("data/.gitignore")).unwrap(), latin);
    fs::write(lab.root.join("state/state.json"), "{ \"files\": [").unwrap();
    lab.fails(DB, "set", json!({ "options": { "name": "Shop" } }), "cannot be read");
    assert_eq!(fs::read_to_string(lab.root.join("state/state.json")).unwrap(), "{ \"files\": [");
}

#[test]
fn adopting_a_file() {
    let lab = Lab::new("adopt");
    lab.sql(
        "app.db",
        "CREATE TABLE a (id INTEGER PRIMARY KEY AUTOINCREMENT, n TEXT); INSERT INTO a (n) VALUES ('x'); CREATE INDEX a_n ON a (n);
         CREATE VIEW v AS SELECT n FROM a; CREATE TRIGGER t AFTER INSERT ON a BEGIN UPDATE a SET n = upper(n) WHERE id = new.id; END;",
    );
    lab.ok("app.db", "apply", json!({ "name": "", "code": "ALTER TABLE a ADD COLUMN m TEXT;", "places": { "a": [1.0, 2.0] } }));
    assert!(!lab.at("db").exists());
    lab.fails("app.db", "apply", json!({ "name": "", "code": "DROP TABLE a", "places": {} }), "view v");
    lab.ok("app.db", "adopt", json!({ "name": "2026-01-01--001--first", "places": {} }));
    let shown = lab.ok("app.db", "project", Value::Null);
    assert_eq!((&shown["loose"], &shown["own"]), (&json!(false), &json!(true)));
    assert_eq!(lab.ok("app.db", "test", Value::Null)["same"], true);
    lab.sql("app.db", "ALTER TABLE a ADD COLUMN by_hand");
    assert_eq!(lab.ok("app.db", "test", Value::Null)["same"], false);
}

#[test]
fn the_test_finds_lost_references() {
    let lab = Lab::shop("lost");
    lab.sql(DB, "PRAGMA foreign_keys = OFF; DELETE FROM users WHERE id = 2");
    let found = lab.ok(DB, "test", Value::Null);
    assert_eq!(found["lost"][0], json!({ "table": "orders", "parent": "users", "column": "user", "where": "id = 3" }));
    assert_eq!((&found["same"], &found["file"], &found["lostCount"]), (&json!(true), &json!([]), &json!(1)));
}

#[test]
fn files_and_settings() {
    let lab = Lab::shop("files");
    lab.ok(DB, "apply", json!({ "name": "2026-02-01--001--x", "code": "CREATE TABLE x (id INTEGER PRIMARY KEY);", "places": {} }));
    lab.write("brisa.json", "{\n  // Mine.\n  \"name\": \"shop\"\n}\n");
    lab.ok(DB, "paths", json!({ "paths": { "migrations": "database/steps", "app": "database/db.ts" } }));
    assert!(lab.at("database/steps/2026-01-01--001--first.sql").exists() && lab.at("database/db.ts").exists());
    let text = lab.read("brisa.json");
    assert!(text.contains("// Mine.") && text.contains("database/steps"), "{text}");
    assert_eq!(lab.ok(DB, "move", json!({ "to": "data/shop.db" })), "data/shop.db");
    assert!(lab.read("database/db.ts").contains("shop.db"), "{}", lab.read("database/db.ts"));
    let shown = lab.ok("data/shop.db", "project", Value::Null);
    assert_eq!((&shown["main"], &shown["migrations"][0]["file"]), (&json!(true), &json!("database/steps/2026-01-01--001--first.sql")));
    lab.ok("data/shop.db", "set", json!({ "options": { "journal": "delete", "readOnly": true, "name": "Shop" } }));
    let options = lab.ok("data/shop.db", "project", Value::Null)["options"].clone();
    assert_eq!((&options["journal"], &options["name"]), (&json!("delete"), &json!("Shop")));
    lab.fails("data/shop.db", "empty", Value::Null, "read only");
    lab.ok("data/shop.db", "set", json!({ "options": { "readOnly": false } }));
    lab.fails("data/shop.db", "removeFile", Value::Null, "The app uses it");
    lab.fails("data/shop.db", "choose", json!({ "path": lab.at("brisa.json") }), "not an SQLite");
    assert!(lab.ok("data/shop.db", "compact", Value::Null).is_i64());
}

/// Another program could write in the middle of a change if looking at the file dropped its locks.
#[cfg(target_os = "linux")]
#[test]
fn looking_keeps_the_locks_of_a_change() {
    use std::os::unix::fs::MetadataExt;
    let p = Lab::shop("locks");
    let path = p.at("db/app.db");
    let id = format!(":{} ", fs::metadata(&path).unwrap().ino());
    let locks = || fs::read_to_string("/proc/locks").unwrap().lines().filter(|l| l.contains(&id)).count();
    let db = Connection::open(&path).unwrap();
    db.execute_batch("PRAGMA journal_mode = delete; BEGIN IMMEDIATE").unwrap();
    let before = locks();
    assert!(before > 0);
    assert!(super::file::is_sqlite(&path));
    assert_eq!(super::file::journal_of(&path), "delete");
    assert_eq!(locks(), before);
}
