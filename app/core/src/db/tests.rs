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
        shown: vec![],
        hidden: vec![],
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

    let schemas = db.schemas().await.unwrap();
    assert!(schemas.contains(&Schema { name: schema.into(), system: false }));
    assert!(schemas.contains(&Schema { name: "mysql".into(), system: true }));
    let names = db.names(schema).await.unwrap();
    assert!(names.contains(&("orders".into(), ["a", "b", "person"].map(String::from).to_vec())));
    assert!(names.contains(&("names".into(), vec!["name".into()])));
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
    let page = |table: &str| Page { schema: schema.into(), table: table.into(), filter: String::new(), order: String::new(), offset: 0 };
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
    let last = Page { filter: "id > 100 # all".into(), order: "id desc # down".into(), offset: 2800, ..page("people") };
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

    edits(db, schema).await;

    // A connection that the server ended says so, once and for all.
    let id = read("SELECT CONNECTION_ID()").await.unwrap().rows[0][0].clone();
    let Cell::Text(id) = id else { panic!() };
    let killed = db.query("w", schema, &format!("KILL {id}"), None, true).await;
    assert!(killed.is_err());
    assert!(matches!(read("SELECT 1").await, Err(Failure::Lost { .. })));
    assert!(db.schemas().await.is_ok());
}

/// Changes to rows: all or none, never over what someone else did, and only where a row can be told apart.
async fn edits(db: &mysql::MySql, schema: &str) {
    let write = async |text: &str| db.query("w", schema, text, None, true).await.map_err(|e| format!("{text}: {e:?}")).unwrap();
    let page = |table: &str, order: &str| Page { schema: schema.into(), table: table.into(), filter: String::new(), order: order.into(), offset: 0 };
    let cell = |column: &str, value: Option<&str>| NewCell { column: column.into(), value: value.map(Into::into), before: None };
    let text = |text: &str| Cell::Text(text.into());
    write(
        "CREATE TABLE e (id BIGINT UNSIGNED PRIMARY KEY, name VARCHAR(10) CHARACTER SET latin1, f FLOAT, d DECIMAL(6,2), t DATETIME(3), \
         j JSON, long_one LONGTEXT, raw VARBINARY(8), twice INT GENERATED ALWAYS AS (id * 0 + 2) STORED, born TIMESTAMP DEFAULT (NOW()))",
    )
    .await;
    write("INSERT INTO e (id, name, f, d, t, j, long_one, raw) VALUES (18446744073709551615, 'it\\'s ñ', 0.1, 1.5, '2026-01-02 03:04:05.678', '{\"a\": 1}', REPEAT('é', 1000), x'00ff'), (1, 'one', NULL, 2, NULL, NULL, 'short', NULL), (2, 'two', NULL, 3, NULL, NULL, NULL, NULL)").await;
    let rows = db.page("e", &page("e", "id desc")).await.unwrap();
    assert_eq!((rows.keys.len(), &rows.fixed), (3, &None));
    let editable: Vec<_> = rows.columns.iter().filter(|c| !c.editable).map(|c| c.name.as_str()).collect();
    assert_eq!(editable, ["raw", "twice"]);
    let (big, two, one) = (&rows.keys[0], &rows.keys[1], &rows.keys[2]);

    // Values of every kind, in one go. A float and a date must compare the same as they were read.
    assert!(db.apply("e", &[Change { key: big.clone(), cells: vec![cell("name", None)] }]).await.is_err(), "not held");
    db.hold("e", big).unwrap();
    db.hold("e", one).unwrap();
    let long = db.cell("e", 0, 6).await.unwrap().text;
    let changes = [
        Change {
            key: big.clone(),
            cells: vec![
                cell("name", Some("'; -- ñ")), cell("f", Some("2.5")), cell("j", Some("{\"b\": \"ñ\"}")), cell("t", Some("2027-01-01")),
                NewCell { column: "long_one".into(), value: Some("🌊".repeat(500)), before: Some(long) },
            ],
        },
        Change { key: one.clone(), cells: vec![cell("name", None), cell("id", Some("5"))] },
    ];
    assert_eq!(db.apply("e", &changes).await.unwrap(), 2);
    let after = db.page("e", &page("e", "id desc")).await.unwrap();
    assert_eq!((&after.rows[0][1], &after.rows[0][2], &after.rows[0][5]), (&text("'; -- ñ"), &text("2.5"), &text("{\"b\": \"ñ\"}")));
    assert_eq!(db.cell("e", 0, 6).await.unwrap().text, "🌊".repeat(500));
    assert_eq!((&after.rows[1][0], &after.rows[1][1]), (&text("5"), &Cell::Null));
    assert!(db.apply("e", &changes).await.is_err(), "released once saved");

    // One that fails takes the others with it, and what does not fit is not cut.
    let five = &after.keys[1];
    db.hold("e", two).unwrap();
    db.hold("e", five).unwrap();
    let change = |key: &String, name: &str| Change { key: key.clone(), cells: vec![cell("name", Some(name))] };
    let Err(Failure::Message { message }) = db.apply("e", &[change(two, "fine"), change(five, "far too long to fit")]).await else { panic!() };
    assert!(message.contains("id 5") && message.ends_with("Nothing was saved."), "{message}");
    // Someone else's change, also in a column that is not sent, also after reading again.
    write("UPDATE e SET d = 9 WHERE id = 2").await;
    db.page("e", &page("e", "id desc")).await.unwrap();
    let Err(Failure::Message { message }) = db.apply("e", &[change(five, "fine"), change(two, "mine")]).await else { panic!() };
    assert!(message.contains("Someone else changed the row id 2"), "{message}");
    write("DELETE FROM e WHERE id = 2").await;
    assert!(db.apply("e", &[change(two, "mine")]).await.is_err());
    let after = db.page("e", &page("e", "id")).await.unwrap();
    assert_eq!((after.rows.len(), &after.rows[0][1]), (2, &Cell::Null));
    // Past what the grid shows of a long value.
    let top = &after.keys[1];
    db.release("e");
    db.hold("e", top).unwrap();
    let before = db.cell("e", 1, 6).await.unwrap().text;
    write("UPDATE e SET long_one = CONCAT(LEFT(long_one, 499), '🌍') WHERE id > 5").await;
    let late = Change { key: top.clone(), cells: vec![NewCell { column: "long_one".into(), value: Some("x".into()), before: Some(before) }] };
    assert!(db.apply("e", &[late]).await.is_err());
    // The session is read only again.
    assert_eq!(db.query("q", schema, "DELETE FROM e", None, false).await.unwrap_err(), Failure::Writes);

    // Rows as text, with long values whole, in the order that was asked.
    write("INSERT INTO e (id, name, f, d, t, j, long_one, raw) VALUES (1, 'a, \"b\"', 0.1, 1.5, '2026-01-02 03:04:05.678', '{\"a\": \"it''s\"}', REPEAT('ñ\\\\\\'\\n', 300), x'00ff'), (2, '', NULL, NULL, NULL, NULL, REPEAT('z', 400), NULL)").await;
    let rows = db.page("e", &page("e", "id")).await.unwrap();
    let keys = [rows.keys[1].clone(), rows.keys[0].clone()];
    let csv = db.export("e", &[], &keys, &[], Format::Csv).await.unwrap();
    let start = format!("id,name,f,d,t,j,long_one,raw,twice,born\n2,\"\",,,,,{},,2,", "z".repeat(400));
    assert!(csv.starts_with(&start) && csv.contains("\"a, \"\"b\"\"\"") && csv.contains(&"ñ\\'\n".repeat(300)), "{csv}");
    let json: serde_json::Value = serde_json::from_str(&db.export("e", &[0, 1], &[], &[], Format::Json).await.unwrap()).unwrap();
    assert_eq!((&json[0]["d"], &json[0]["raw"], &json[1]["f"]), (&serde_json::json!(1.5), &serde_json::json!("0x00ff"), &serde_json::Value::Null));
    // Cells of their own: the columns that any row has, with nothing where a row does not.
    let cells = [vec![1, 3], vec![0]];
    let some = async |format| db.export("e", &[0, 1], &[], &cells, format).await.unwrap();
    assert_eq!(some(Format::Csv).await, "id,name,d\n,\"a, \"\"b\"\"\",1.50\n2,,\n");
    assert_eq!(some(Format::Json).await, "[\n  {\"id\": null, \"name\": \"a, \\\"b\\\"\", \"d\": 1.50},\n  {\"id\": 2, \"name\": null, \"d\": null}\n]\n");
    assert_eq!(some(Format::Sql).await, "INSERT INTO `e` (`id`, `name`, `d`) VALUES\n  (DEFAULT, 'a, \"b\"', 1.50),\n  (2, DEFAULT, DEFAULT);\n");
    assert!(db.export("e", &[0], &[], &[vec![8]], Format::Sql).await.is_err());
    // The insert makes the same rows again.
    let insert = db.export("e", &[], &keys, &[], Format::Sql).await.unwrap();
    assert!(insert.starts_with("INSERT INTO `e` (`id`, `name`") && !insert.contains("`twice`"), "{insert}");
    let sums = "SELECT SUM(CRC32(CONCAT_WS('|', id, name, f, d, t, j, long_one, HEX(raw), born))) FROM e WHERE id < 3";
    let sum = async || db.query("q", schema, sums, None, false).await.unwrap().rows;
    let before = sum().await;
    write("DELETE FROM e WHERE id < 3").await;
    write(&insert).await;
    assert_eq!(sum().await, before);
    assert!(db.export("e", &[], &["gone".into()], &[], Format::Csv).await.is_err());
    // From a query: its one table, or none.
    db.query("q", schema, "SELECT id, id AS n FROM e WHERE id < 2", None, false).await.unwrap();
    assert_eq!(db.export("q", &[0], &[], &[], Format::Sql).await.unwrap(), "INSERT INTO `e` (`id`, `n`) VALUES\n  (1, 1);\n");
    db.query("q", schema, "SELECT 1 AS a", None, false).await.unwrap();
    assert_eq!(db.export("q", &[0], &[], &[], Format::Tsv).await.unwrap(), "a\n1\n");
    assert!(db.export("q", &[0], &[], &[], Format::Sql).await.unwrap().starts_with("INSERT INTO `table_name`"));

    // Which rows can be told apart.
    write("CREATE TABLE u (a INT NOT NULL, b VARCHAR(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL, c INT, UNIQUE KEY k (c), UNIQUE KEY z (a, b))").await;
    write("INSERT INTO u VALUES (1, '007', NULL), (1, '7', NULL)").await;
    let rows = db.page("u", &page("u", "b")).await.unwrap();
    db.hold("u", &rows.keys[0]).unwrap();
    db.apply("u", &[Change { key: rows.keys[0].clone(), cells: vec![cell("c", Some("3"))] }]).await.unwrap();
    let rows = db.page("u", &page("u", "b")).await.unwrap();
    assert_eq!((&rows.rows[0][2], &rows.rows[1][2]), (&text("3"), &Cell::Null));
    write("CREATE TABLE n (a INT, UNIQUE KEY k (a))").await;
    assert!(db.page("n", &page("n", "")).await.unwrap().fixed.unwrap().contains("key"));
    assert!(db.page("v", &page("names", "")).await.unwrap().fixed.unwrap().contains("view"));

    // A page as a query gives the same rows.
    let asked = Page { filter: "id > 5 -- big".into(), ..page("e", "id desc") };
    let query = db.text(&asked);
    assert_eq!(query, "SELECT *\nFROM `e`\nWHERE id > 5 -- big\nORDER BY id desc;\n");
    assert_eq!(db.query("q", schema, &query, None, false).await.unwrap().rows.len(), 1);
}
