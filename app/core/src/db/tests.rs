//! Against a real server: the one in `BRISA_TEST_MYSQL` (`user:password@host:port`, with rights to create databases),
//! else a Docker container. Skipped without either.

use super::{store::Tls, *};
use std::{process::Command, time::Duration};

struct Server {
    address: String,
    container: Option<String>,
}

impl Drop for Server {
    fn drop(&mut self) {
        if let Some(id) = &self.container {
            let _ = Command::new("docker").args(["rm", "-f", id]).output();
        }
    }
}

fn docker(args: &[&str]) -> Option<String> {
    let out = Command::new("docker").args(args).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_owned())
}

fn server() -> Option<Server> {
    if let Ok(address) = std::env::var("BRISA_TEST_MYSQL") {
        return Some(Server { address, container: None });
    }
    docker(&["info"])?;
    let id = docker(&["run", "-d", "-p", "127.0.0.1::3306", "-e", "MYSQL_ROOT_PASSWORD=test", "mysql:8.4"])?;
    let port = docker(&["port", &id, "3306/tcp"])?.rsplit(':').next()?.to_owned();
    Some(Server { address: format!("root:test@127.0.0.1:{port}"), container: Some(id) })
}

fn connection(address: &str) -> (Connection, String) {
    let (login, place) = address.rsplit_once('@').unwrap();
    let (user, password) = login.split_once(':').unwrap();
    let (host, port) = place.rsplit_once(':').unwrap();
    let connection = Connection {
        id: "test".into(),
        name: "test".into(),
        kind: Kind::MySql,
        host: host.into(),
        port: port.parse().unwrap(),
        user: user.into(),
        database: String::new(),
        tls: Tls::On,
        ca: String::new(),
        ssh: None,
        keep: store::Keep::None,
    };
    (connection, password.into())
}

#[tokio::test(flavor = "multi_thread")]
async fn mysql() {
    let Some(server) = server() else {
        eprintln!("skipped: no BRISA_TEST_MYSQL and no Docker");
        return;
    };
    let (connection, password) = connection(&server.address);
    // A container takes a while to start.
    let mut opened = mysql::MySql::open(&connection, Some(password.clone()), None).await;
    for _ in 0..if server.container.is_some() { 120 } else { 0 } {
        if opened.is_ok() {
            break;
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
        opened = mysql::MySql::open(&connection, Some(password.clone()), None).await;
    }
    let db = opened.map_err(|e| format!("{e:?}")).unwrap();
    let schema = format!("brisa_test_{}", std::process::id());
    let write = |text: String| {
        let db = &db;
        async move { db.query("w", "", &text, None, true).await.map_err(|e| format!("{text}: {e:?}")).unwrap() }
    };
    write(format!("CREATE DATABASE {schema}")).await;
    let name = schema.clone();
    let result = tokio::spawn(async move { check(&db, &name).await }).await;
    // Also when a check failed, and with a connection of its own: the last check ends one.
    let db = mysql::MySql::open(&connection, Some(password.clone()), None).await.map_err(|e| format!("{e:?}")).unwrap();
    db.query("w", "", &format!("DROP DATABASE {schema}"), None, true).await.unwrap();
    result.unwrap();

    let wrong = mysql::MySql::open(&connection, Some("wrong".into()), None).await.err().unwrap();
    assert!(matches!(wrong, Failure::Password { secret: Secret::Database, .. }), "{wrong:?}");
    assert!(!format!("{wrong:?}").contains("wrong"));
}

async fn check(db: &mysql::MySql, schema: &str) {
    let write = async |text: &str| db.query("w", schema, text, None, true).await.map_err(|e| format!("{text}: {e:?}")).unwrap();
    let read = async |text: &str| db.query("q", schema, text, None, false).await;
    write("CREATE TABLE people (id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL COMMENT 'Full name', notes LONGTEXT, photo BLOB, extra JSON, big BIGINT UNSIGNED, place POINT, UNIQUE KEY by_name (name))").await;
    write("CREATE TABLE orders (a INT, b INT, person INT UNSIGNED, PRIMARY KEY (a, b), CONSTRAINT fk FOREIGN KEY (person) REFERENCES people (id) ON DELETE CASCADE)").await;
    write("CREATE VIEW names AS SELECT name FROM people").await;
    write("CREATE TABLE `odd ``name` (`a ``b` TEXT)").await;
    write("INSERT INTO `odd ``name` VALUES (REPEAT('x', 1000)), (NULL)").await;
    write("INSERT INTO people (name, notes, photo, extra, big, place) VALUES ('Ana Núñez 🌊', REPEAT('ñ', 200000), x'00ff', '{\"a\": 1}', 18446744073709551615, POINT(1, 2)), ('Luis', NULL, NULL, NULL, NULL, NULL)").await;
    write("SET SESSION cte_max_recursion_depth = 5000").await;
    let many = write("INSERT INTO people (name) WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3000) SELECT CONCAT('p', i) FROM n").await;
    assert_eq!(many.affected, Some(3000));

    assert!(db.schemas().await.unwrap().contains(&schema.to_owned()));
    let objects = db.objects(schema).await.unwrap();
    let names: Vec<_> = objects.iter().map(|o| (o.name.as_str(), o.view)).collect();
    assert_eq!(names, [("names", true), ("odd `name", false), ("orders", false), ("people", false)]);

    let orders = db.table(schema, "orders").await.unwrap();
    assert_eq!(orders.indexes[0].columns, ["a", "b"]);
    let key = &orders.foreign_keys[0];
    assert_eq!((key.table.as_str(), &key.references[..], key.on_delete.as_str()), ("people", &["id".to_owned()][..], "CASCADE"));
    assert!(orders.create.starts_with("CREATE TABLE `orders`"));
    assert_eq!(db.table(schema, "people").await.unwrap().columns[1].comment, "Full name");
    assert!(db.table(schema, "names").await.unwrap().create.contains("VIEW"));

    // Pages, and values whole.
    let page = |table: &str| Page { schema: schema.into(), table: table.into(), filter: String::new(), order: None, offset: 0 };
    let first = db.page("p", &page("people")).await.unwrap();
    assert_eq!((first.rows.len(), first.more), (200, true));
    let text = |text: &str| Cell::Text(text.into());
    let ana = &first.rows[0];
    assert_eq!((&ana[0], &ana[1], &ana[4], &ana[5], &ana[6]), (&text("1"), &text("Ana Núñez 🌊"), &text("{\"a\": 1}"), &text("18446744073709551615"), &text("POINT(1 2)")));
    assert_eq!(ana[2], Cell::Part { text: "ñ".repeat(300), size: 400_000, binary: false });
    assert_eq!(ana[3], Cell::Part { text: "0x00ff".into(), size: 2, binary: true });
    assert_eq!(first.rows[1][2], Cell::Null);
    let notes = db.cell("p", 0, 2).await.unwrap();
    assert_eq!((notes.text, notes.cut), ("ñ".repeat(200_000), false));
    assert_eq!(db.cell("p", 0, 3).await.unwrap().text, "0x00ff");
    let odd = db.page("odd", &page("odd `name")).await.unwrap();
    assert_eq!(odd.rows.len(), 2);
    assert_eq!(db.cell("odd", 0, 0).await.unwrap().text.len(), 1000);
    let last = Page { filter: "id > 100 # all".into(), order: Some(Order { column: "id".into(), descending: true }), offset: 2800, ..page("people") };
    let last = db.page("p", &last).await.unwrap();
    assert_eq!((last.rows.len(), last.more, &last.rows[101][0]), (102, false, &text("101")));
    db.forget("p");
    assert!(db.cell("p", 0, 2).await.is_err());

    // Nothing changes without `write`, also not through a filter or a word the check does not know.
    for sql in ["DELETE FROM people", "DROP TABLE orders", "WITH x AS (SELECT 1) DELETE FROM people", "SET GLOBAL max_connections = 5"] {
        assert_eq!(read(sql).await.unwrap_err(), Failure::Writes, "{sql}");
    }
    assert!(read("SELECT 1; DROP TABLE orders").await.is_err());
    assert!(matches!(read("USE mysql").await, Err(Failure::Message { .. })));
    assert!(matches!(read("SELECT nothing FROM people").await, Err(Failure::Message { .. })));

    // A big result stops at its limit, and the connection goes on, in the same session.
    write("SET @kept = 7").await;
    let big = read("SELECT a.id FROM people a, people b, people c").await.unwrap();
    assert_eq!((big.rows.len(), big.more), (1000, true));
    assert_eq!(read("SELECT @kept, DATABASE()").await.unwrap().rows[0], [text("7"), text(schema)]);
    let at_cursor = db.query("q", schema, "select 1; select 'ñ', 2", Some(12), false).await.unwrap();
    assert_eq!(at_cursor.rows[0], [text("ñ"), text("2")]);

    // Cancel ends the query and nothing else. `SLEEP` would answer 1 instead of failing.
    let slow = read("SELECT COUNT(*) FROM people a, people b, people c WHERE a.name < b.name AND MD5(c.name) <> b.name");
    let stop = async {
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(db.page("p", &page("orders")).await.unwrap().rows.len(), 0, "browsing does not wait for it");
        db.cancel(Lane::Query).await.unwrap();
    };
    let (slow, ()) = tokio::join!(slow, stop);
    assert_eq!(slow.unwrap_err(), Failure::Cancelled);
    assert_eq!(read("SELECT @kept").await.unwrap().rows[0], [text("7")]);

    // A connection that the server ended says so, once and for all.
    let id = read("SELECT CONNECTION_ID()").await.unwrap().rows[0][0].clone();
    let Cell::Text(id) = id else { panic!() };
    let killed = db.query("w", schema, &format!("KILL {id}"), None, true).await;
    assert!(killed.is_err());
    assert!(matches!(read("SELECT 1").await, Err(Failure::Lost { .. })));
    assert!(db.schemas().await.is_ok());
}
