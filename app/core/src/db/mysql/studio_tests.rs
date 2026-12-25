//! The panel's commands against a real server: the one in `BRISA_TEST_MYSQL`, as for `db/tests.rs`. Skipped without it.
//! They write settings, so also without a folder of their own in `XDG_CONFIG_HOME`.

use super::{super::*, place::*, studio::*};
use serde_json::{Value, json};
use std::{collections::HashMap, fs, path::PathBuf};
use store::{Connection, Tls};
use tauri::{Manager, State, test::MockRuntime};

const GENERAL: General = General { before: true, daily: false, keep: 5 };

struct Bench {
    app: tauri::App<MockRuntime>,
    root: PathBuf,
    id: String,
    database: String,
}

fn message(e: Failure) -> String {
    match e {
        Failure::Message { message } => message,
        e => format!("{e:?}"),
    }
}

impl Bench {
    /// A project with a connection to an empty database.
    async fn new(name: &str) -> Option<Self> {
        let address = std::env::var("BRISA_TEST_MYSQL").ok()?;
        let Some(settings) = std::env::var_os("XDG_CONFIG_HOME").filter(|v| v.to_string_lossy().contains("test")) else {
            eprintln!("skipped: XDG_CONFIG_HOME is not a folder for tests");
            return None;
        };
        fs::create_dir_all(PathBuf::from(settings).join("brisa")).unwrap();
        let (login, place) = address.rsplit_once('@').unwrap();
        let (user, password) = login.split_once(':').unwrap();
        let (host, port) = place.rsplit_once(':').unwrap();
        let id = format!("t{}{name}", std::process::id());
        let root = std::env::temp_dir().join(format!("brisa-mysql-{id}"));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("deno.json"), "{}").unwrap();
        let database = format!("brisa_{id}");
        let mut connection = Connection {
            id: id.clone(),
            name: "Local".into(),
            kind: Default::default(),
            host: host.into(),
            port: port.parse().unwrap(),
            user: user.into(),
            database: String::new(),
            tls: Tls::On,
            ca: String::new(),
            ssh: None,
            keep: store::Keep::None,
            shown: vec![],
            hidden: vec![],
        };
        let app = tauri::test::mock_app();
        app.manage(Databases::default());
        let typed = || Secrets { password: Some(password.into()), ssh: None };
        if open(&app.state::<Databases>(), &connection, typed(), vec![]).await.is_err() {
            // An older MariaDB has no certificate of its own.
            connection.tls = Tls::Off;
            open(&app.state::<Databases>(), &connection, typed(), vec![]).await.unwrap();
        }
        db_save_connection(&root, connection);
        Some(Self { app, root, id: format!("my-{id}"), database })
    }

    fn state(&self) -> State<'_, Databases> {
        self.app.state()
    }

    fn id(&self) -> String {
        self.id.clone()
    }

    async fn setup(&self, id: &str, database: &str, way: &str, create: bool) -> Result<()> {
        let setup = json!({ "database": database, "create": create, "way": way, "paths": {}, "use": false, "options": {}, "day": "2026-01-02" });
        mysql_setup(id.into(), serde_json::from_value(setup).unwrap(), self.state()).await
    }

    async fn sql(&self, id: &str, text: &str) -> Value {
        serde_json::to_value(mysql_run(id.into(), "k".into(), text.into(), HashMap::new(), true, self.state()).await.unwrap()).unwrap()
    }

    /// The rows of a query, as JSON.
    async fn ask(&self, id: &str, text: &str) -> Value {
        let answer = mysql_run(id.into(), "k".into(), text.into(), HashMap::new(), false, self.state()).await.unwrap();
        serde_json::from_str(serde_json::to_value(answer).unwrap()["json"].as_str().unwrap()).unwrap()
    }

    async fn project(&self, id: &str) -> Value {
        serde_json::to_value(mysql_project(id.into(), GENERAL, self.app.handle().clone(), self.state()).await.unwrap()).unwrap()
    }

    async fn apply(&self, id: &str, name: &str, code: &str) -> Result<Value> {
        let done = mysql_apply(id.into(), name.into(), code.into(), Places::from([("users".into(), (10.4, 20.0))]), GENERAL, self.state()).await?;
        Ok(serde_json::to_value(done).unwrap())
    }

    async fn backups(&self) -> Value {
        serde_json::to_value(mysql_backups(self.id(), self.state()).await.unwrap()).unwrap()
    }

    async fn end(self) {
        mysql_drop_database(self.id(), GENERAL, self.state()).await.unwrap();
        fs::remove_dir_all(&self.root).unwrap();
        fs::remove_dir_all(folder(&self.id).unwrap()).ok();
    }
}

fn db_save_connection(root: &std::path::Path, connection: Connection) {
    store::put(&root.to_string_lossy(), connection, [(Secret::Database, None), (Secret::Ssh, None)]).unwrap();
}

const TABLES: &str = "CREATE TABLE users (\n  id INT AUTO_INCREMENT PRIMARY KEY,\n  email VARCHAR(100) NOT NULL UNIQUE,\n  role ENUM('a','b;c') NOT NULL DEFAULT 'a',\n  bio TEXT,\n  photo BLOB,\n  CHECK (email <> 'x''y')\n);\n\
    -- Orders; of users\nCREATE TABLE orders (id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, note_id INT, total DECIMAL(10,2) DEFAULT 0, \
    CONSTRAINT orders_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE);\n\
    CREATE TABLE notes (id INT PRIMARY KEY, user_id INT, CONSTRAINT notes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL);\n\
    CREATE TABLE bills (id INT PRIMARY KEY, order_id INT NOT NULL, CONSTRAINT bills_order FOREIGN KEY (order_id) REFERENCES orders (id));\n\
    CREATE VIEW buyers AS SELECT u.id, u.email FROM users u JOIN orders o ON o.user_id = u.id;\n";

#[tokio::test(flavor = "multi_thread")]
async fn changes_undo_and_migrations() {
    let Some(b) = Bench::new("a").await else { return };
    let id = b.id();
    let guess = serde_json::to_value(mysql_guess(id.clone(), b.state()).await.unwrap()).unwrap();
    assert_eq!((guess["ready"].clone(), guess["migrationsIn"].clone(), guess["options"]["env"].clone()), (json!(false), json!(0), json!("local")));
    assert!(b.setup(&id, "no`good", "migrations", true).await.is_err());
    b.setup(&id, &b.database, "migrations", true).await.unwrap();
    assert!(b.root.join("db/mod.ts").exists());
    assert_eq!(fs::read_to_string(b.root.join("db/.gitignore")).unwrap(), "backups/\n");

    let made = b.apply(&id, "2026-01-02--001--first", TABLES).await.unwrap();
    assert_eq!(made["stopped"], Value::Null);
    let p = b.project(&id).await;
    let names: Vec<_> = p["structure"]["tables"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["bills", "buyers", "notes", "orders", "users"]);
    assert_eq!((p["ready"].clone(), p["own"].clone(), p["undo"].clone(), p["loose"].clone()), (json!(true), json!(true), json!(true), json!(false)));
    assert!(p["migrations"][0]["at"].as_u64().unwrap() > 1_700_000_000_000, "{}", p["migrations"]);
    assert_eq!(p["places"]["users"], json!([10.0, 20.0]));
    assert_eq!(p["structure"]["checks"].as_array().unwrap().len(), 1);
    assert_eq!(p["structure"]["links"].as_array().unwrap().len(), 3);

    b.sql(&id, "INSERT INTO users (email, bio, photo) VALUES ('ana@x', 'it''s\\n🌊', x'00ff'), ('bo@x', NULL, '')").await;
    // One that a server refuses leaves nothing behind.
    let e = b.apply(&id, "2026-01-02--002--bad", "ALTER TABLE users ADD COLUMN n INT;\nALTER TABLE gone ADD COLUMN n INT;").await.unwrap_err();
    assert!(message(e).contains("gone"));
    assert_eq!(fs::read_dir(b.root.join("db/migrations")).unwrap().count(), 1);
    assert_eq!(b.ask(&id, "SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'n'").await, json!([{ "n": 0 }]));

    // Only the rows stop this one, so it fails halfway and waits.
    let half = b.apply(&id, "2026-01-02--002--short", "ALTER TABLE users ADD COLUMN age INT;\nALTER TABLE users MODIFY bio TEXT NOT NULL;\nALTER TABLE users ADD COLUMN late INT;").await.unwrap();
    assert!(half["stopped"].as_str().unwrap().starts_with("1 of 3"), "{half}");
    let p = b.project(&id).await;
    assert_eq!((p["stopped"]["at"].clone(), p["stopped"]["of"].clone(), p["stopped"]["sql"].clone()), (json!(2), json!(3), json!("ALTER TABLE users MODIFY bio TEXT NOT NULL")));
    assert!(mysql_migrate(id.clone(), None, GENERAL, b.state()).await.is_err());
    b.sql(&id, "UPDATE users SET bio = '' WHERE bio IS NULL").await;
    mysql_migrate(id.clone(), None, GENERAL, b.state()).await.unwrap();
    let p = b.project(&id).await;
    assert_eq!((p["stopped"].clone(), p["undo"].clone()), (Value::Null, json!(false)));
    assert_eq!(b.ask(&id, "SELECT late FROM users WHERE id = 1").await, json!([{ "late": null }]));

    // Undo brings the rows back too.
    b.apply(&id, "2026-01-02--003--drop", "ALTER TABLE users DROP COLUMN bio,\n  ALGORITHM = INSTANT;").await.unwrap();
    mysql_undo(id.clone(), GENERAL, b.state()).await.unwrap();
    assert_eq!(b.ask(&id, "SELECT bio, HEX(photo) AS p FROM users WHERE id = 1").await, json!([{ "bio": "it's\n🌊", "p": "00FF" }]));
    let p = b.project(&id).await;
    assert_eq!((p["migrations"].as_array().unwrap().len(), p["undo"].clone()), (2, json!(false)));
    assert_eq!(b.ask(&id, "SELECT COUNT(*) AS n FROM buyers").await, json!([{ "n": 0 }]));

    // A new clone of the project makes the same tables.
    let test = serde_json::to_value(mysql_test(id.clone(), b.state()).await.unwrap()).unwrap();
    assert!(test.as_array().unwrap().iter().all(|t| t["state"] == "good"), "{test:#}");
    mysql_clear(id.clone(), GENERAL, b.state()).await.unwrap();
    assert_eq!(b.project(&id).await["structure"]["tables"], json!([]));
    mysql_migrate(id.clone(), Some("2026-01-02--001--first".into()), GENERAL, b.state()).await.unwrap();
    let p = b.project(&id).await;
    assert_eq!((p["migrations"][0]["at"].is_null(), p["migrations"][1]["at"].is_null()), (false, true));
    b.end().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn rows_and_queries() {
    let Some(b) = Bench::new("b").await else { return };
    let id = b.id();
    b.setup(&id, &b.database, "direct", true).await.unwrap();
    b.apply(&id, "x", TABLES).await.unwrap();
    assert!(!b.root.join("db").exists());
    let cells = |all: &[(&str, Option<&str>)]| all.iter().map(|(k, v)| (k.to_string(), v.map(str::to_owned))).collect::<std::collections::BTreeMap<_, _>>();
    let add = |table: &str, all: &[(&str, Option<&str>)]| mysql_insert(id.clone(), table.into(), cells(all), b.state());
    let ana = add("users", &[("email", Some("ana@x"))]).await.unwrap().unwrap();
    add("users", &[("email", Some("bo@x")), ("bio", Some("long ".repeat(200).as_str()))]).await.unwrap();
    assert!(add("users", &[("email", Some("ana@x"))]).await.is_err());
    let order = add("orders", &[("user_id", Some("1")), ("total", Some("1.50"))]).await.unwrap().unwrap();
    add("notes", &[("id", Some("7")), ("user_id", Some("1"))]).await.unwrap();

    let read = |filter: &str| mysql_rows(id.clone(), "grid".into(), "users".into(), filter.into(), String::new(), 0, b.state());
    let rows = serde_json::to_value(read("").await.unwrap()).unwrap();
    assert_eq!((rows["keys"][0].as_str(), rows["rows"].as_array().unwrap().len()), (Some(ana.as_str()), 2));
    assert_eq!(serde_json::to_value(read("id = 1").await.unwrap()).unwrap()["how"], "by key");
    assert_eq!(serde_json::to_value(read("bio = 'x'").await.unwrap()).unwrap()["how"], "reads every row");
    let _ = read("").await.unwrap();
    db_hold(b.id()[3..].into(), "grid".into(), ana.clone(), b.state()).await.unwrap();
    let change = json!([{ "key": ana, "cells": [{ "column": "email", "value": "new@x", "before": null }] }]);
    mysql_save(id.clone(), "grid".into(), serde_json::from_value(change).unwrap(), b.state()).await.unwrap();

    let refs = serde_json::to_value(mysql_refs(id.clone(), "users".into(), ana.clone(), b.state()).await.unwrap()).unwrap();
    assert_eq!(refs, json!([{ "table": "notes", "field": "user_id", "count": 1, "where": "`user_id` = 1" }, { "table": "orders", "field": "user_id", "count": 1, "where": "`user_id` = 1" }]));
    let tried = |table: &str, key: &str| mysql_try_delete(id.clone(), table.into(), key.into(), b.state());
    let gone = serde_json::to_value(tried("users", &ana).await.unwrap()).unwrap();
    assert_eq!(gone, json!({ "gone": [{ "table": "orders", "count": 1 }], "emptied": [{ "table": "notes", "count": 1 }], "stopped": "" }));
    add("bills", &[("id", Some("1")), ("order_id", Some("1"))]).await.unwrap();
    let stopped = serde_json::to_value(tried("orders", &order).await.unwrap()).unwrap();
    assert!(stopped["stopped"].as_str().unwrap().contains("bills.order_id"), "{stopped}");
    assert_eq!(b.ask(&id, "SELECT COUNT(*) AS n FROM orders").await, json!([{ "n": 1 }]));
    assert!(tried("users", "1 OR 1").await.is_err());
    let names = serde_json::to_value(mysql_names(id.clone(), "users".into(), b.state()).await.unwrap()).unwrap();
    assert_eq!(names[1], json!({ "id": "1", "name": "new@x" }));

    // Queries.
    let run = |text: &str, write| mysql_run(id.clone(), "q".into(), text.into(), HashMap::from([(":who".into(), "new@x".into())]), write, b.state());
    let one = serde_json::to_value(run("SELECT id FROM users WHERE email = :who", false).await.unwrap()).unwrap();
    assert_eq!(one["json"], "[\n  {\"id\": 1}\n]\n", "{one}");
    assert!(!one["plan"].as_array().unwrap().is_empty());
    assert_eq!(run("DELETE FROM users", false).await.unwrap_err(), Failure::Writes);
    assert!(run("UPDATE users SET role = 'b;c'; UPDATE users SET email = 'same'", true).await.is_err());
    assert_eq!(b.ask(&id, "SELECT DISTINCT role FROM users").await, json!([{ "role": "a" }]));
    assert_eq!(b.sql(&id, "UPDATE users SET role = 'b;c'").await["changed"], 2);
    assert_eq!(b.sql(&id, "INSERT INTO users (email) VALUES ('c')").await["last"], 4);
    assert!(run("USE mysql", true).await.is_err());
    // After it wrote, the session only reads again.
    let sly = run("SELECT 1; /* */ CALL nothing()", false).await.unwrap_err();
    assert_eq!(sly, Failure::Writes);

    // One that takes too long, and one that is stopped.
    let set = |options: Value| mysql_set(id.clone(), serde_json::from_value(options).unwrap(), None);
    set(json!({ "limit": 1 })).await.unwrap();
    let slow = "SELECT COUNT(*) FROM information_schema.COLUMNS a, information_schema.COLUMNS b, information_schema.COLUMNS c WHERE a.COLUMN_NAME <> CONCAT(b.COLUMN_NAME, c.COLUMN_NAME)";
    let e = message(run(slow, false).await.unwrap_err());
    assert!(e.contains("more than 1 seconds"), "{e}");
    set(json!({ "limit": 0 })).await.unwrap();
    let (stopped, _) = tokio::join!(run(slow, false), async {
        tokio::time::sleep(std::time::Duration::from_millis(700)).await;
        let running = serde_json::to_value(mysql_server(id.clone(), b.state()).await.unwrap()).unwrap();
        let mine = running["running"].as_array().unwrap().iter().find(|r| r["mine"] == true).unwrap_or_else(|| panic!("{running}"));
        mysql_stop(id.clone(), mine["id"].as_u64().unwrap(), b.state()).await.unwrap();
    });
    assert_eq!(stopped.unwrap_err(), Failure::Cancelled);

    set(json!({ "readOnly": true })).await.unwrap();
    assert!(message(run("DELETE FROM users", true).await.unwrap_err()).contains("Read only"));
    assert!(mysql_delete(id.clone(), "users".into(), ana.clone(), b.state()).await.is_err());
    set(json!({})).await.unwrap();

    // What a change would find in the rows.
    let ask = json!([{ "id": "a", "table": "users", "bad": "`email` NOT LIKE '%@%'", "value": "`email`", "cut": "CHAR_LENGTH(`email`) > 3" }]);
    let found = serde_json::to_value(mysql_check(id.clone(), serde_json::from_value(ask).unwrap(), b.state()).await.unwrap()).unwrap();
    assert_eq!(found["a"], json!({ "rows": 3, "bad": 1, "cut": 2, "values": ["c"] }));
    let made = vec![cells(&[("email", Some("z1"))]), cells(&[("email", Some("z1"))]), cells(&[("email", Some("z2"))])];
    assert_eq!(mysql_fill(id.clone(), "users".into(), made, b.state()).await.unwrap(), 2);
    let before = mysql_version(id.clone(), b.state()).await.unwrap();
    b.sql(&id, "CREATE TABLE more (id INT)").await;
    assert_ne!(before, mysql_version(id.clone(), b.state()).await.unwrap());
    b.end().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn backups_copies_and_files() {
    let Some(b) = Bench::new("c").await else { return };
    let id = b.id();
    b.setup(&id, &b.database, "direct", true).await.unwrap();
    b.apply(&id, "x", TABLES).await.unwrap();
    b.sql(
        &id,
        "INSERT INTO users (email, bio, photo) VALUES ('a', 'back\\\\slash \\'q\\' \\n;', x'0027ff5c'), ('b', '', NULL); \
         INSERT INTO orders (user_id, total) VALUES (1, -0.10)",
    )
    .await;
    let made: String = "CREATE TRIGGER t BEFORE INSERT ON notes FOR EACH ROW BEGIN SET NEW.id = NEW.id + 1; SET NEW.id = NEW.id; END".into();
    {
        let db = db(&b.state(), &id).await.unwrap();
        mysql_async::prelude::Queryable::query_drop(&mut db.writer().await.unwrap(), made).await.unwrap();
    }
    let name = mysql_snapshot(id.clone(), GENERAL, b.state()).await.unwrap();
    let all = b.backups().await;
    assert_eq!((all[0]["rows"].clone(), all[0]["since"].clone(), all[0]["why"].clone()), (json!(3), json!(0), json!("By hand")));

    // A copy with migrations of nobody, that can be changed and thrown away.
    let copy = mysql_copy(id.clone(), Some(name.clone()), b.state()).await.unwrap();
    let whole = "SELECT id, email, bio, HEX(photo) AS p, role FROM users ORDER BY id";
    assert_eq!(b.ask(&copy, whole).await, b.ask(&id, whole).await);
    b.sql(&copy, "INSERT INTO notes (id) VALUES (1); DELETE FROM users").await;
    assert_eq!(b.ask(&copy, "SELECT id FROM notes").await, json!([{ "id": 2 }]));
    assert_eq!(b.ask(&id, "SELECT COUNT(*) AS n FROM users").await, json!([{ "n": 2 }]));
    let shown = serde_json::to_value(mysql_databases(b.root.to_string_lossy().into(), b.state()).await.unwrap()).unwrap();
    assert_eq!((shown.as_array().unwrap().len(), shown[1]["copy"].clone(), shown[1]["name"].clone()), (2, json!(true), json!("Copy of Local")));
    mysql_forget(copy.clone(), b.state()).await.unwrap();
    assert_eq!(serde_json::to_value(mysql_databases(b.root.to_string_lossy().into(), b.state()).await.unwrap()).unwrap().as_array().unwrap().len(), 1);

    b.sql(&id, "DELETE FROM users; CREATE TABLE extra (id INT)").await;
    assert_eq!(b.backups().await[0]["since"], 3);
    mysql_return(id.clone(), name.clone(), GENERAL, b.state()).await.unwrap();
    assert_eq!(b.ask(&id, "SELECT COUNT(*) AS n FROM orders").await, json!([{ "n": 1 }]));
    assert_eq!(b.project(&id).await["structure"]["tables"].as_array().unwrap().len(), 5);
    assert_eq!(b.backups().await.as_array().unwrap().len(), 3);

    // Out and in again, and a file that stops halfway.
    let file = b.root.join("out.sql").to_string_lossy().into_owned();
    mysql_file(id.clone(), file.clone(), false, GENERAL, b.state()).await.unwrap();
    b.sql(&id, "DELETE FROM users").await;
    mysql_file(id.clone(), file.clone(), true, GENERAL, b.state()).await.unwrap();
    assert_eq!(b.ask(&id, "SELECT COUNT(*) AS n FROM users").await, json!([{ "n": 2 }]));
    fs::write(&file, "DROP TABLE IF EXISTS extra; DELETE FROM users; SELECT nothing FROM nowhere;").unwrap();
    let e = message(mysql_file(id.clone(), file.clone(), true, GENERAL, b.state()).await.unwrap_err());
    assert!(e.contains("nowhere") && e.ends_with("The database is as it was."), "{e}");
    assert_eq!(b.ask(&id, "SELECT COUNT(*) AS n FROM users").await, json!([{ "n": 2 }]));
    fs::write(&file, "CREATE DATABASE x; USE x;").unwrap();
    assert!(mysql_file(id.clone(), file, true, GENERAL, b.state()).await.is_err());
    assert!(mysql_drop(id.clone(), "../x.sql.gz".into(), b.state()).await.is_err());
    mysql_drop(id.clone(), name, b.state()).await.unwrap();
    b.end().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_project_starts_from_its_tables() {
    let Some(b) = Bench::new("d").await else { return };
    let id = b.id();
    b.setup(&id, &b.database, "direct", true).await.unwrap();
    b.apply(&id, "x", TABLES).await.unwrap();
    b.apply(&id, "x", "CREATE FUNCTION twice(n INT) RETURNS INT DETERMINISTIC BEGIN DECLARE m INT; SET m = n * 2; RETURN m; END;").await.unwrap();
    b.setup(&id, &b.database, "adopt", false).await.unwrap();
    let p = b.project(&id).await;
    assert_eq!((p["migrations"].as_array().unwrap().len(), p["migrations"][0]["at"].is_null(), p["loose"].clone()), (1, false, json!(false)));
    let first = fs::read_to_string(b.root.join("db/migrations/2026-01-02--001--first.sql")).unwrap();
    assert!(!first.contains("DEFINER=") && !first.contains(&b.database), "{first}");

    // Migrations made on a copy reach the project, and wait for its database.
    let copy = mysql_copy(id.clone(), None, b.state()).await.unwrap();
    b.apply(&copy, "2026-01-02--002--age", "ALTER TABLE users ADD COLUMN age INT;").await.unwrap();
    assert_eq!(b.project(&copy).await["ahead"], true);
    assert_eq!(b.project(&id).await["migrations"].as_array().unwrap().len(), 1);
    assert_eq!(mysql_keep(copy, b.state()).await.unwrap(), id);
    assert!(b.project(&id).await["migrations"][1]["at"].is_null());
    mysql_migrate(id.clone(), None, GENERAL, b.state()).await.unwrap();

    // The first one makes all of it again.
    let before = b.project(&id).await["structure"]["columns"].clone();
    mysql_clear(id.clone(), GENERAL, b.state()).await.unwrap();
    mysql_migrate(id.clone(), None, GENERAL, b.state()).await.unwrap();
    assert_eq!(b.project(&id).await["structure"]["columns"], before);
    // With its functions, and with what a migration makes that has statements of its own.
    let bodies = "CREATE TRIGGER doubled BEFORE INSERT ON notes FOR EACH ROW BEGIN IF NEW.id > 1 THEN SET NEW.id = twice(NEW.id); END IF; SET NEW.user_id = NULL; END;\nINSERT INTO notes (id) VALUES (4);";
    b.apply(&id, "2026-01-02--003--doubled", bodies).await.unwrap();
    assert_eq!(b.ask(&id, "SELECT id FROM notes").await, json!([{ "id": 8 }]));

    // Paths.
    let stamp = mysql_stamp(id.clone()).await.unwrap();
    let root = b.root.to_string_lossy().into_owned();
    mysql_paths(root.clone(), serde_json::from_value(json!({ "migrations": "sql/migrations", "app": "src/db.ts" })).unwrap()).await.unwrap();
    assert_ne!(stamp, mysql_stamp(id.clone()).await.unwrap());
    assert!(fs::read_to_string(b.root.join("src/db.ts")).unwrap().contains("\"../sql/migrations/\""));
    assert_eq!(mysql_there(root.clone(), "sql/migrations".into()).await.unwrap(), Some(3));
    assert_eq!(mysql_there(root, "../x".into()).await.unwrap(), None);
    fs::write(b.root.join("brisa.json"), r#"{ "mysql": { "migrations": "sql/migrations", "app": "src/db.ts" } }"#).unwrap();
    mysql_default(id.clone(), b.state()).await.unwrap();
    let p = b.project(&id).await;
    assert_eq!((p["main"].clone(), p["migrations"].as_array().unwrap().len()), (json!(true), 3));
    b.end().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_backup_brings_back_what_there_was() {
    let Some(b) = Bench::new("e").await else { return };
    let id = b.id();
    b.setup(&id, &b.database, "direct", true).await.unwrap();
    b.sql(&id, "CREATE TABLE posts (id INT PRIMARY KEY, body TEXT); CREATE TABLE sizes (id INT PRIMARY KEY, f FLOAT, g FLOAT(9,2), d DOUBLE, j JSON, b BIT(4))").await;
    // Words that a dump has at its start are only text here.
    b.sql(&id, "INSERT INTO posts VALUES (1, 'how to use sql_log_bin'), (2, 'GTID_PURGED'), (3, '/*!32312 IF NOT EXISTS*/')").await;
    b.sql(
        &id,
        "INSERT INTO sizes VALUES (1, 1234567, 1234567.25, 0.1, '{\"a\":1}', b'1010'), (2, 0.1, -0.5, 1e300, NULL, NULL), (3, 3.4028234e38, NULL, 16777217, '[]', b'1'), (4, NULL, 0, NULL, '1.5', b'0')",
    )
    .await;
    let looks = ["SELECT * FROM posts ORDER BY id", "SELECT id, f + 0E0 AS f, g + 0E0 AS g, d, j, HEX(b) AS b FROM sizes ORDER BY id"];
    let before = [b.ask(&id, looks[0]).await, b.ask(&id, looks[1]).await];
    let name = mysql_snapshot(id.clone(), GENERAL, b.state()).await.unwrap();
    b.sql(&id, "DELETE FROM posts; DELETE FROM sizes").await;
    mysql_return(id.clone(), name, GENERAL, b.state()).await.unwrap();
    assert_eq!([b.ask(&id, looks[0]).await, b.ask(&id, looks[1]).await], before);
    b.end().await;
}
