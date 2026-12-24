import { strict as assert } from "node:assert";
import { DatabaseSync } from "node:sqlite";
import { diff, field, follow, inPlace, migrationOf, newTable, refName, rename, schemaSql, tableSql, type Model } from "./model.ts";
import { modelOf, type RawSchema } from "./schema.ts";
import { swap } from "./sql.ts";

/** As app/core/src/sqlite/schema.rs reads it. */
function raw(db: DatabaseSync): RawSchema {
  const all = (sql: string, name = "") => db.prepare(sql).all(...(name ? [name] : [])) as any[];
  const columns = (t: string) => all("SELECT name, type, \"notnull\" AS required, dflt_value AS \"default\", pk AS key, hidden FROM pragma_table_xinfo(?1) WHERE hidden <> 1", t).map((c) => ({ ...c, required: !!c.required, generated: c.hidden > 1 }));
  return {
    tables: all("SELECT s.name, s.sql, l.type, l.wr, l.strict FROM sqlite_schema s JOIN pragma_table_list l ON l.schema = 'main' AND l.name = s.name WHERE s.type = 'table' AND s.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND l.type <> 'shadow' ORDER BY s.rowid").map((t) => ({
      name: t.name, sql: t.sql, module: t.type === "virtual", strict: !!t.strict, withoutRowid: !!t.wr, columns: columns(t.name),
      references: all("SELECT id, \"from\", \"table\", \"to\", on_update AS onUpdate, on_delete AS onDelete FROM pragma_foreign_key_list(?1)", t.name),
      indexes: all("SELECT name, \"unique\", origin, partial FROM pragma_index_list(?1)", t.name).map((i) => ({ ...i, unique: !!i.unique, partial: !!i.partial, columns: all("SELECT name FROM pragma_index_info(?1) ORDER BY seqno", i.name).map((c) => c.name), sql: all("SELECT sql FROM sqlite_schema WHERE name = ?1", i.name)[0]?.sql ?? null })),
    })),
    views: all("SELECT name, sql FROM sqlite_schema WHERE type = 'view'").map((v) => ({ ...v, columns: [] })),
    triggers: all("SELECT name, tbl_name AS \"table\", sql FROM sqlite_schema WHERE type = 'trigger'"),
  };
}
const open = (sql: string) => { const db = new DatabaseSync(":memory:"); db.exec(sql); return db; };
const read = (db: DatabaseSync) => modelOf(raw(db), {});
/** Without what is about the drawing, and with names in place of ids. */
const plain = (m: Model) => JSON.parse(JSON.stringify(m.map((t) => ({ ...t, id: "", x: 0, y: 0, more: [...t.more].sort(), fields: t.fields.map((f) => ({ ...f, id: "", indexName: undefined, ref: f.ref && m.find((x) => x.id === f.ref)!.name })) })).sort((a, b) => a.name.localeCompare(b.name))));
/** Changes the tables of a database, and sees that they are what was drawn. */
function apply(db: DatabaseSync, to: (m: Model) => Model, answers: Record<string, string> = {}) {
  const { views, triggers } = raw(db), old = read(db), now = follow(old, to(old)), steps = diff(old, now);
  const sql = migrationOf(old, now, steps, answers, views, triggers);
  db.exec("PRAGMA foreign_keys = OFF; BEGIN");
  db.exec(sql);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  for (const v of raw(db).views) db.prepare(`SELECT * FROM "${v.name}"`).all();
  db.exec("COMMIT; PRAGMA foreign_keys = ON");
  assert.deepEqual(plain(read(db)), plain(now), sql);
  assert.equal(raw(db).triggers.length, triggers.length);
  assert.equal(raw(db).views.length, views.length);
  return { sql, steps };
}
const inTable = (name: string, to: (t: Model[number]) => Model[number]) => (m: Model) => m.map((t) => (t.name === name ? to(t) : t));
const inField = (table: string, name: string, to: (f: Model[number]["fields"][number]) => Model[number]["fields"][number]) => inTable(table, (t) => ({ ...t, fields: t.fields.map((f) => (f.name === name ? to(f) : f)) }));

const SHOP = `
CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT, active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)), made TEXT DEFAULT (datetime('now', '-1 day'))) STRICT;
CREATE TABLE orders ( -- the ones, of the shop (all)
  id INTEGER PRIMARY KEY, "user" INTEGER NOT NULL REFERENCES users ON DELETE CASCADE ON UPDATE CASCADE,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'it''s (paid), sent')), total REAL CHECK (total >= 0), note VARCHAR(80),
  data TEXT CHECK (json_valid(data)), UNIQUE ("user", note), CONSTRAINT rich CHECK (total < 1000 OR status <> 'new')
);
CREATE INDEX orders_status ON orders (status);
CREATE INDEX orders_late ON orders (total DESC);
CREATE INDEX orders_two ON orders (status, total) WHERE total > 5;
CREATE TABLE pairs (a INTEGER NOT NULL REFERENCES users (id), b INTEGER NOT NULL REFERENCES orders (id), PRIMARY KEY (a, b)) WITHOUT ROWID;
CREATE VIEW rich AS SELECT u.name, o.total FROM orders o JOIN users u ON u.id = o."user" WHERE o.total > 10;
CREATE TRIGGER orders_new AFTER INSERT ON orders BEGIN UPDATE orders SET note = 'orders ' || new.id WHERE id = new.id AND note IS NULL; END;
INSERT INTO users (id, email, name) VALUES (1, 'a@a', 'Ana'), (2, 'b@a', NULL), (9, 'c@a', 'Cy'); DELETE FROM users WHERE id = 9;
INSERT INTO orders (id, "user", total, note) VALUES (1, 1, 20, 'x'), (2, 1, 5, NULL), (3, 2, NULL, NULL);
INSERT INTO pairs VALUES (1, 1), (2, 1);
`;

Deno.test("tables read as they are written, and written again they are the same", () => {
  const db = open(SHOP), m = read(db), { views, triggers } = raw(db);
  assert.ok(m.every((t) => !t.fixed));
  const orders = m.find((t) => t.name === "orders")!, by = Object.fromEntries(orders.fields.map((f) => [f.name, f]));
  assert.deepEqual([by.status.kind, by.status.options, by.data.kind, by.user.kind, by.user.onUpdate, by.note.declared], ["choice", ["new", "it's (paid), sent"], "json", "ref", "CASCADE", "VARCHAR(80)"]);
  assert.deepEqual([orders.more.length, orders.rest.length], [2, 2]);
  assert.deepEqual(plain(read(open(schemaSql(m, views, triggers)))), plain(m));
});

Deno.test("what the diagram cannot write again is told", () => {
  const m = read(open(`
    CREATE TABLE a (x INTEGER, y INTEGER, z INTEGER AS (x + y), PRIMARY KEY (y, x));
    CREATE TABLE b (x INTEGER, y INTEGER, FOREIGN KEY (x, y) REFERENCES a (y, x));
    CREATE TABLE c (x TEXT PRIMARY KEY ON CONFLICT REPLACE);
    CREATE TABLE d (x TEXT REFERENCES gone (x), n);
    CREATE VIRTUAL TABLE e USING fts5(t);`));
  assert.deepEqual(m.map((t) => !!t.fixed), [true, true, true, true, true]);
  assert.equal(m[4].module, true);
  assert.ok(inPlace(m[3], { ...m[3], fields: [...m[3].fields, field({ name: "more", optional: true })] }));
});

Deno.test("changes in place", () => {
  const db = open(SHOP);
  const { sql } = apply(db, (m) => {
    const next = inTable("users", (t) => ({ ...t, name: "people", fields: [...t.fields.map((f) => (f.name === "name" ? rename(f, "full name") : f)), field({ name: "age", kind: "integer", optional: true, check: "age > 0", index: "index" })] }))(m);
    return inField("orders", "status", (f) => rename(f, "state"))([...next, newTable("tags", 0, 0, [field({ name: "text", index: "unique" })])]);
  });
  assert.ok(!sql.includes("_new"), sql);
  assert.equal(db.prepare('SELECT count("full name") AS n FROM people').get()!.n, 1);
});

Deno.test("a table that is made again keeps its rows, its number, and what reads it", () => {
  const db = open(SHOP);
  const { sql } = apply(db, (m) => inField("users", "name", (f) => ({ ...f, optional: false }))(inField("orders", "total", (f) => ({ ...rename(f, "sum"), kind: "integer", declared: undefined, check: undefined }))(m)), { "users.name": "No one" });
  assert.ok(sql.includes("DROP TRIGGER IF EXISTS orders_new") && sql.includes("DROP VIEW IF EXISTS rich"), sql);
  assert.deepEqual(db.prepare("SELECT name FROM users ORDER BY id").all().map((r) => r.name), ["Ana", "No one"]);
  assert.equal(db.prepare("SELECT count(*) AS n FROM pairs").get()!.n, 2);
  db.exec("INSERT INTO users (email, name) VALUES ('d@a', 'Di'); INSERT INTO orders (id, user) VALUES (7, 1)");
  assert.equal(db.prepare("SELECT max(id) AS id FROM users").get()!.id, 10);
  assert.equal(db.prepare("SELECT note FROM orders WHERE id = 7").get()!.note, "orders 7");
});

Deno.test("columns go with their indexes, and relations with their tables", () => {
  const db = open(SHOP);
  const { steps } = apply(db, inTable("orders", (t) => ({ ...t, fields: t.fields.filter((f) => f.name !== "status") })));
  assert.ok(steps.some((s) => s.text.includes("orders_two")));
  apply(db, (m) => m.filter((t) => t.name !== "pairs"));
  const related = open("CREATE TABLE a (id INTEGER PRIMARY KEY); CREATE TABLE b (id INTEGER PRIMARY KEY, n TEXT); INSERT INTO a VALUES (4); INSERT INTO b VALUES (1, 'x')");
  apply(related, (m) => inTable("b", (t) => ({ ...t, fields: [...t.fields, field({ id: "new", name: refName(m[0]), kind: "ref", ref: m[0].id, index: "index", onDelete: "CASCADE" })] }))(m), { new: "4" });
});

Deno.test("names change only where they are names", () => {
  assert.equal(swap("a = 'a' AND \"A\" > b.a -- a", "a", "c"), "c = 'a' AND c > b.c -- a");
  assert.equal(tableSql([], { ...newTable("t", 0, 0), withoutRowid: true }).split("\n").at(-1), ") STRICT, WITHOUT ROWID;");
});
