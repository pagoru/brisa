import { strict as assert } from "node:assert";
import { diff, field, migrationOf, rename, tableSql, viewsAfter, type Field, type Model } from "./model.ts";
import { clean, modelOf, viewsOf, type Structure } from "./structure.ts";

type Column = Structure["columns"][number];
const column = (table: string, name: string, type: string, part: Partial<Column> = {}): Column => ({ table, name, type, nullable: false, default: null, key: false, extra: "", comment: "", collation: null, generated: "", ...part });
const TEXT = "utf8mb4_0900_ai_ci";
/** As app/core/src/db/mysql/tables.rs reads it. */
const shop = (part: Partial<Structure> = {}): Structure => ({
  maria: false,
  collation: TEXT,
  tables: ["orders", "users"].map((name) => ({ name, view: false, rows: 2, exact: true, collation: TEXT, comment: "" })),
  columns: [
    column("orders", "id", "int", { key: true, extra: "auto_increment" }),
    column("orders", "user_id", "int unsigned"),
    column("orders", "status", "enum('new','it''s')", { default: "it's", collation: TEXT }),
    column("orders", "total", "decimal(10,2)", { default: "0.00" }),
    column("orders", "at", "datetime", { default: "CURRENT_TIMESTAMP", extra: "DEFAULT_GENERATED on update CURRENT_TIMESTAMP" }),
    column("orders", "vat", "decimal(10,2)", { nullable: true, extra: "STORED GENERATED", generated: "(`total` * 0.2)" }),
    column("users", "id", "int unsigned", { key: true, extra: "auto_increment" }),
    column("users", "email", "varchar(190)", { collation: TEXT }),
  ],
  indexes: [
    { table: "orders", name: "by_user", unique: false, column: "user_id", partial: false },
    { table: "orders", name: "two", unique: false, column: "status", partial: false },
    { table: "orders", name: "two", unique: false, column: "at", partial: false },
    { table: "users", name: "email", unique: true, column: "email", partial: false },
  ],
  links: [{ table: "orders", name: "bought", column: "user_id", schema: null, to: "users", field: "id", onUpdate: "NO ACTION", onDelete: "CASCADE" }],
  checks: [{ table: "users", name: "mail", sql: "(`email` <> _utf8mb4'x''y')", inline: false }],
  views: [{ name: "paid", sql: "select `u`.`email` AS `email`,sum(`shop`.`orders`.`total`) AS `total` from (`shop`.`orders` join `shop`.`users` `u` on((`u`.`id` = `shop`.`orders`.`user_id`))) where (`u`.`email` <> 'orders') group by `u`.`email`" }],
  ...part,
});
const migrate = (old: Model, now: Model, views = [] as { name: string; sql: string }[]) => migrationOf(old, now, diff(old, now), {}, views);
const on = (m: Model, table: string, name: string, to: (f: Field) => Field) => m.map((t) => (t.name !== table ? t : { ...t, fields: t.fields.map((f) => (f.name === name ? to(f) : f)) }));

Deno.test("tables are written again as the server has them", () => {
  const m = modelOf(shop()), [orders, users] = m;
  assert.equal(tableSql(m, orders), `CREATE TABLE orders (
  id INT NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  status ENUM('new', 'it''s') NOT NULL DEFAULT 'it''s',
  total DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  vat DECIMAL(10,2) GENERATED ALWAYS AS (total * 0.2) STORED,
  PRIMARY KEY (id),
  KEY by_user (user_id),
  CONSTRAINT bought FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  KEY two (status, at)
) COLLATE ${TEXT};`);
  assert.match(tableSql(m, users), /CONSTRAINT mail CHECK \(email <> 'x''y'\)/);
  assert.deepEqual(diff(m, modelOf(shop())), []);
});

Deno.test("what a server adds to SQL goes, but not from its texts", () => {
  assert.equal(clean("((`a` > 1) and (`order` <> _latin1'`a`'))"), "(a > 1) and (`order` <> '`a`')");
  assert.equal(clean("(`a` > 1) or (`b` > 1)"), "(a > 1) or (b > 1)");
});

Deno.test("JSON of MariaDB is found also after its column was renamed", () => {
  const maria = shop({
    maria: true, views: [], links: [], indexes: [],
    columns: [column("users", "id", "int(11)", { key: true }), column("users", "data", "longtext", { collation: "utf8mb4_bin" }), column("users", "n", "int(11)", { default: "NULL", nullable: true })],
    checks: [{ table: "users", name: "old", sql: "json_valid(`data`)", inline: true }, { table: "users", name: "m", sql: "`n` > 1", inline: true }],
  });
  const [, users] = modelOf(maria);
  assert.deepEqual(users.fields.map((f) => [f.kind, f.check, f.inline]), [["integer", undefined, undefined], ["json", undefined, undefined], ["integer", "n > 1", true]]);
  assert.equal(users.more, undefined);
});

Deno.test("a table changes in few statements, and keeps the names of the server", () => {
  const old = modelOf(shop());
  assert.equal(migrate(old, on(old, "orders", "total", (f) => rename(f, "price"))), "ALTER TABLE orders\n  RENAME COLUMN total TO price,\n  ALGORITHM = INSTANT;\n");
  const added = old.map((t) => (t.name === "users" ? { ...t, fields: [...t.fields, field({ name: "nick", size: "40", optional: true }), field({ name: "born", kind: "day", optional: true })] } : t));
  assert.equal(migrate(old, added), "ALTER TABLE users\n  ADD COLUMN nick VARCHAR(40),\n  ADD COLUMN born DATE,\n  ALGORITHM = INSTANT;\n");
  const steps = diff(old, on(old, "users", "email", (f) => ({ ...f, size: "20" })));
  assert.equal(steps[0].cut, "CHAR_LENGTH(email) > 20");
});

Deno.test("a default that is the time is set and taken away with the whole column", () => {
  const old = modelOf(shop()), without = on(old, "orders", "at", (f) => ({ ...f, default: undefined, touch: undefined }));
  assert.match(migrate(old, without), /MODIFY COLUMN `?at`? DATETIME NOT NULL,/);
  assert.match(migrate(without, old), /MODIFY COLUMN `?at`? DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,/);
  // The rows that exist get the time, and MariaDB would keep it as the default.
  const added = old.map((t) => (t.name === "users" ? { ...t, fields: [...t.fields, field({ name: "seen", kind: "date" })] } : t));
  assert.match(migrate(old, added), /ADD COLUMN seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP[^]*MODIFY COLUMN seen DATETIME NOT NULL,/);
});

Deno.test("views follow what is renamed, but not in their texts and names", () => {
  const s = shop(), old = modelOf(s), views = viewsOf(s, "shop");
  const now = on(old, "users", "email", (f) => rename(f, "order")).map((t) => (t.name === "orders" ? { ...t, name: "all orders" } : t));
  assert.equal(viewsAfter(old, now, views)[0].sql, "SELECT u.`order` AS email,sum(`all orders`.total) AS total\nFROM (`all orders` join users u on((u.id = `all orders`.user_id)))\nWHERE (u.`order` <> 'orders')\nGROUP BY u.`order`");
  assert.deepEqual(viewsAfter(old, old, views), views);
});

Deno.test("two tables that take each other's name", () => {
  const s = shop(), old = modelOf(s), now = old.map((t) => ({ ...t, name: t.name === "users" ? "orders" : "users" }));
  assert.match(viewsAfter(old, now, viewsOf(s, "shop"))[0].sql, /FROM \(users join orders u on/);
});
