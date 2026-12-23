// The mock's service: what the Rust side of Brisa would do with SQLite, over a real SQLite in memory.
import initSqlJs from "./lib/sql-asm.js";
import { arrange, box, defaultText, diff, inOrder, keyField, lit, q, typeText, type Field, type Model, type Table, type View } from "./lite/model";
import { statements } from "./lite/language";

type Sql = any;
const DAY = 86400000;
export let lib: any;
export const ready = initSqlJs().then((s: any) => { lib = s; });
/** The project's folder, set by the stub of Tauri. */
export const disk = { write: (_path: string, _text: string) => {}, remove: (_path: string) => {}, has: (_path: string) => false };
const wrong = (message: unknown): never => { throw { kind: "message", message: message instanceof Error ? message.message : String(message) }; };

export type Paths = { migrations: string; app: string };
const PATHS: Paths = { migrations: "db/migrations", app: "db/mod.ts" };
const OPTIONS = { name: "", readOnly: false, foreignKeys: true, journal: "wal", wait: 5000, confirm: "", before: "", daily: "", keep: null as number | null };
const dir = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
/** How a file refers to another. */
const from = (file: string, to: string) => { const a = dir(file).split("/").filter(Boolean), b = to.split("/"); while (a.length && b.length > 1 && a[0] === b[0]) a.shift(), b.shift(); return (a.length ? "../".repeat(a.length) : "./") + b.join("/"); };

export const rows = (db: Sql, sql: string, values?: any): any[] => { const s = db.prepare(sql), all = []; try { if (values) s.bind(values); while (s.step()) all.push(s.getAsObject()); } finally { s.free(); } return all; };
export const one = (db: Sql, sql: string, values?: any) => Object.values(rows(db, sql, values)[0] ?? {})[0] as any;
export const list = (db: Sql, sql: string): any[][] => { const s = db.prepare(sql), all = []; try { while (s.step()) all.push(s.get()); } finally { s.free(); } return all; };
export const keys = (db: Sql, on: boolean) => db.run(`PRAGMA foreign_keys = ${on ? "ON" : "OFF"}`);

// The project.
type Migration = { name: string; text: string };
type Places = Record<string, [number, number]>;
type Folder = { migrations: Migration[]; places: Places; main: string; paths: Paths };
const PLACES: Places = { users: [0, 60], coupons: [0, 330], orders: [340, 60], order_items: [680, 20], products: [1020, 90], sessions: [340, 360], wishes: [680, 250] };
const FIRST: Migration = { name: "2026-11-02--001--shop", text: `CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (created_at IS datetime(created_at))
) STRICT;
CREATE UNIQUE INDEX users_email ON users (email);

CREATE TABLE coupons (
  code TEXT PRIMARY KEY NOT NULL,
  percent INTEGER NOT NULL CHECK (percent BETWEEN 1 AND 90),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
) STRICT;

CREATE TABLE products (
  sku TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  price REAL NOT NULL CHECK (price >= 0),
  stock INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags)),
  size TEXT CHECK (size IN ('S', 'M', 'L'))
) STRICT;

CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  coupon_code TEXT REFERENCES coupons (code) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'paid', 'sent', 'returned')),
  total REAL NOT NULL CHECK (total >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (created_at IS datetime(created_at))
) STRICT;
CREATE INDEX orders_user_id ON orders (user_id);
CREATE INDEX orders_coupon_code ON orders (coupon_code);
CREATE INDEX orders_status ON orders (status);

CREATE TABLE order_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  sku TEXT NOT NULL REFERENCES products (sku) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1)
) STRICT;
CREATE INDEX order_items_order_id ON order_items (order_id);
CREATE INDEX order_items_sku ON order_items (sku);

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  device TEXT NOT NULL
) STRICT;
CREATE INDEX sessions_user_id ON sessions (user_id);

CREATE TABLE wishes (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  sku TEXT NOT NULL REFERENCES products (sku) ON DELETE CASCADE,
  PRIMARY KEY (user_id, sku)
) STRICT;
CREATE INDEX wishes_sku ON wishes (sku);

CREATE VIEW customers AS
SELECT users.id, users.name, count(orders.id) AS orders, round(coalesce(sum(orders.total), 0), 2) AS spent
FROM users
LEFT JOIN orders ON orders.user_id = users.id
GROUP BY users.id;
` };
const SECOND: Migration = { name: "2026-12-21--001--add-orders-channel", text: "ALTER TABLE orders ADD COLUMN channel TEXT NOT NULL DEFAULT 'web' CHECK (channel IN ('web', 'phone'));\n" };
const shop = (part: Partial<Folder> = {}): Folder => ({ migrations: [FIRST, SECOND], places: { ...PLACES }, main: "db/local.db", paths: PATHS, ...part });
const folders: Record<string, Folder> = {
  shop: shop(),
  existing: shop({ main: "data/app.db", paths: { migrations: "migrations", app: "src/db.ts" } }),
  empty: { migrations: [], places: {}, main: "db/local.db", paths: PATHS },
};
type Saved = { name: string; at: number; why: string; auto: boolean; bytes: Uint8Array };
type Db = { folder: string; at: string; file: string; host?: string; detail?: string; hidden?: boolean; loose?: boolean; copy?: string; from?: number; options?: Partial<typeof OPTIONS>; db?: Sql; places?: Places; back?: { bytes: Uint8Array; migrations: Migration[] }; saved?: Saved[] };
const DATABASES: Record<string, Db> = {
  local: { folder: "shop", at: "shop", file: "db/local.db" },
  test: { folder: "shop", at: "shop", file: "db/test.db" },
  old: { folder: "shop", at: "shop", file: "data/shop-2025.db" },
  blog: { folder: "shop", at: "shop", file: "~/Downloads/blog.db", loose: true, hidden: true, places: {} },
  other: { folder: "shop", at: "other", file: "db/local.db", host: "Emma's computer" },
  none: { folder: "shop", at: "choose", file: "" },
  existing: { folder: "existing", at: "existing", file: "data/app.db" },
  empty: { folder: "empty", at: "empty", file: "db/local.db" },
};
const key = (id: string) => id.replace(/^lite-/, "");
const dbOf = (id: string) => DATABASES[key(id)] ?? wrong("This database is not in the list any more.");
const folderOf = (id: string) => folders[dbOf(id).folder];
const optionsOf = (d: Db) => ({ ...OPTIONS, ...d.options });
let project = "shop", at = "shop";
/** `other` and `choose` are the shop too, on a computer with another database or none. */
export const inProject = (name: string) => { at = name; project = name === "empty" || name === "existing" ? name : "shop"; };
export const theProject = () => project;
export const queriesDir = () => `${dir(folders[project].paths.app)}queries`;

const appText = (f: Folder) => `/** Opens the database, and runs the migrations that it does not have yet. */
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

export const db = new DatabaseSync(process.env.DB_PATH ?? "${f.main}");
db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = OFF");
db.exec("CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");

const folder = new URL("${from(f.paths.app, f.paths.migrations)}/", import.meta.url);
for (const file of readdirSync(folder).filter((name) => name.endsWith(".sql")).sort()) {
  const name = file.slice(0, -4);
  if (db.prepare("SELECT 1 FROM migrations WHERE name = ?").get(name)) continue;
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(readFileSync(new URL(file, folder), "utf8"));
    if (db.prepare("PRAGMA foreign_key_check").get()) throw new Error(\`\${name} leaves rows that refer to nothing\`);
    db.prepare("INSERT INTO migrations (name) VALUES (?)").run(name);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
db.exec("PRAGMA foreign_keys = ON");
`;
let written = new Set<string>();
const save = (id: string) => {
  const d = dbOf(id), f = folderOf(id), all = new Set<string>();
  if (d.copy || (d.loose && folders[project].migrations.length)) return;
  const put = (path: string, text: string) => { all.add(path); disk.write(path, text); };
  if (f.migrations.length) {
    for (const m of f.migrations) put(`${f.paths.migrations}/${m.name}.sql`, m.text);
    put(`${dir(f.paths.app)}diagram.json`, `{\n${Object.entries(f.places).map(([n, [x, y]]) => `  ${JSON.stringify(n)}: [${Math.round(x)}, ${Math.round(y)}]`).join(",\n")}\n}\n`);
    put(`${dir(f.main) || "db/"}.gitignore`, "*.db*\nbackups/\n");
    if (f.paths !== PATHS) put("brisa.json", `${JSON.stringify({ sqlite: f.paths }, null, 2)}\n`);
    put(f.paths.app, appText(f));
  }
  for (const path of written) if (!all.has(path)) disk.remove(path);
  written = all;
};

/** As the file that the app imports does it. */
function migrate(db: Sql, all: Migration[]) {
  keys(db, false);
  db.run("CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
  for (const m of all) {
    if (one(db, "SELECT 1 FROM migrations WHERE name = ?", [m.name])) continue;
    db.run("BEGIN");
    try { db.exec(m.text); whole(db); db.run("INSERT INTO migrations (name) VALUES (?)", [m.name]); db.run("COMMIT"); } catch (e) { db.run("ROLLBACK"); throw e; }
  }
  keys(db, true);
}
/** After a change of the tables: references and views still lead somewhere. */
function whole(db: Sql) {
  const bad = rows(db, "PRAGMA foreign_key_check");
  if (bad.length) throw new Error(`${bad.length} ${bad.length === 1 ? "row" : "rows"} of ${bad[0].table} would refer to nothing in ${bad[0].parent}.`);
  for (const { name } of rows(db, "SELECT name FROM sqlite_schema WHERE type = 'view'")) try { db.exec(`SELECT * FROM ${q(name)} LIMIT 0`); } catch (e) { throw new Error(`The view ${name} reads something that is gone: ${(e as Error).message}. Change or drop it first, with a query.`); }
}
const bytesOf = (db: Sql): Uint8Array => { const b = db.export(); keys(db, true); return b; };

// What a database is made of.
const tablesIn = (db: Sql) => rows(db, "SELECT name, sql FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'migrations' ORDER BY rowid") as { name: string; sql: string }[];
const viewsIn = (db: Sql) => rows(db, "SELECT name, sql FROM sqlite_schema WHERE type = 'view'") as View[];
/** The parts between the commas of a `CREATE TABLE`. */
function partsOf(sql: string) {
  const start = sql.indexOf("(") + 1, all: string[] = [];
  let depth = 0, quote = "", last = start;
  for (let i = start; i < sql.length; i++) {
    const c = sql[i];
    if (quote) { if (c === quote) quote = ""; continue; }
    if (c === "'" || c === '"') quote = c;
    else if (c === "(") depth++;
    else if ((c === "," && !depth) || (c === ")" && !depth--)) { all.push(sql.slice(last, i).trim()); last = i + 1; if (c === ")") break; }
  }
  return all;
}
const checksOf = (part: string) => {
  const all: string[] = [];
  for (const m of part.matchAll(/\bCHECK\s*\(/gi)) { let depth = 1, i = m.index! + m[0].length; const a = i; for (; depth && i < part.length; i++) depth += part[i] === "(" ? 1 : part[i] === ")" ? -1 : 0; all.push(part.slice(a, i - 1).trim()); }
  return all;
};
const NORMAL: Record<string, Field["kind"]> = { INTEGER: "integer", INT: "integer", REAL: "real", TEXT: "text", BLOB: "blob", ANY: "any" };
function read(db: Sql, places: Places): Model {
  const all = tablesIn(db);
  const model = all.map(({ name, sql }): Table => {
    const parts = partsOf(sql), info = rows(db, `PRAGMA table_info(${q(name)})`), refs = rows(db, `PRAGMA foreign_key_list(${q(name)})`), more: string[] = [];
    const fields = info.map((c): Field => {
      const own = parts.find((p) => p.replace(/^["`\[]/, "").toLowerCase().startsWith(c.name.toLowerCase()) && !/\w/.test(p.replace(/^["`\[]/, "")[c.name.length] ?? "")) ?? "";
      const type = String(c.type).toUpperCase(), f: Field = { id: `${name}.${c.name}`, name: c.name, kind: NORMAL[type] ?? (/BOOL/.test(type) ? "boolean" : /DATE|TIME/.test(type) ? "date" : /INT/.test(type) ? "integer" : /CHAR|CLOB|TEXT/.test(type) ? "text" : /REAL|FLOA|DOUB|DEC|NUM/.test(type) ? "real" : "any"), optional: !c.notnull && !c.pk, key: !!c.pk, index: "", onDelete: "" };
      if (!NORMAL[type] || type === "INT") f.declared = c.type;
      if (c.pk && /\bAUTOINCREMENT\b/i.test(own)) f.auto = true;
      if (c.dflt_value !== null) f.default = String(c.dflt_value);
      for (const check of checksOf(own)) {
        const m = /^"?(\w+)"? IN \((.*)\)$/is.exec(check);
        if (m && m[2].replace(/\s/g, "") === "0,1") { f.kind = "boolean"; if (f.declared !== undefined) f.check = check; }
        else if (m && /^'/.test(m[2])) f.kind = "choice", f.options = [...m[2].matchAll(/'((?:[^']|'')*)'/g)].map((x) => x[1].replaceAll("''", "'"));
        else if (/^json_valid\("?\w+"?\)$/i.test(check)) f.kind = "json";
        else if (/^"?(\w+)"? IS datetime\("?\1"?\)$/i.test(check)) f.kind = "date";
        else f.check = check;
      }
      const ref = refs.find((r) => r.from === c.name);
      if (ref) f.kind = "ref", f.ref = ref.table, f.onDelete = ref.on_delete === "NO ACTION" ? "" : ref.on_delete;
      return f;
    });
    for (const i of rows(db, `PRAGMA index_list(${q(name)})`)) {
      const columns = rows(db, `PRAGMA index_info(${q(i.name)})`), f = fields.find((f) => f.name === columns[0]?.name);
      if (i.origin === "pk") continue;
      if (columns.length === 1 && f && !i.partial) { f.index = i.unique ? "unique" : "index"; if (i.origin === "u") f.inline = true; else f.indexName = i.name; }
      else if (i.origin === "c") more.push(one(db, "SELECT sql FROM sqlite_schema WHERE name = ?", [i.name]));
    }
    return { id: name, name, fields, more, strict: /\)\s*STRICT/i.test(sql), x: places[name]?.[0] ?? NaN, y: places[name]?.[1] ?? NaN };
  });
  // A name of another case, or a table that is gone.
  for (const f of model.flatMap((t) => t.fields)) if (f.ref) { f.ref = model.find((t) => t.name.toLowerCase() === f.ref!.toLowerCase())?.id; if (!f.ref) f.kind = "integer"; }
  if (model.every((t) => Number.isNaN(t.x))) return arrange(model);
  let y = Math.max(...model.map((t) => (Number.isNaN(t.y) ? 0 : t.y + box.height(t))));
  return model.map((t) => (Number.isNaN(t.x) ? ((y += 40), { ...t, x: 0, y: (y += box.height(t)) - box.height(t) }) : t));
}
/** The tables that the migrations of the project make. */
const made = (f: Folder) => { const db = new lib.Database(); migrate(db, f.migrations); return db; };
const infoOf = (m: Model, t: Table, f: Field) => {
  const to = m.find((x) => x.id === f.ref), k = to && keyField(to);
  const plain = f.kind === "ref" ? (k?.kind === "text" ? "text" : "number") : f.kind === "integer" || f.kind === "real" ? "number" : f.kind === "choice" ? "option" : f.kind === "any" ? "text" : f.kind;
  return { name: f.name, type: typeText(m, f) === "key" ? "integer" : typeText(m, f), optional: f.optional, key: f.key, ref: to && k ? { table: to.name, field: k.name } : undefined, options: f.options, default: f.default === undefined ? undefined : f.kind === "date" && /^CURRENT/.test(f.default) ? "now" : defaultText(f), plain };
};
const modelOf = (db: Sql) => read(db, {});
const table = (db: Sql, name: string) => { const m = modelOf(db), t = m.find((t) => t.name === name); if (!t) wrong(`There is no table ${name}.`); return { m, t: t! }; };

// Made-up rows, the same each time.
let seed = 11;
export const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
export const pick = <T,>(all: T[]) => all[Math.floor(random() * all.length)];
export const stamp = (when: number) => new Date(when).toISOString().slice(0, 19).replace("T", " ");
export function insert(db: Sql, name: string, row: Record<string, any>) { const names = Object.keys(row); db.run(`INSERT INTO ${q(name)} ${names.length ? `(${names.map(q).join(", ")}) VALUES (${names.map(() => "?").join(", ")})` : "DEFAULT VALUES"}`, Object.values(row)); return one(db, "SELECT last_insert_rowid()"); }
function fill(db: Sql, small: boolean) {
  const now = Date.now(), ago = (days: number) => stamp(now - days * DAY - random() * DAY / 2), channel = tablesIn(db).find((t) => t.name === "orders")!.sql.includes("channel");
  const people = ["Ana Ruiz", "Bo Larsen", "Chloe Martin", "Dev Patel", "Emma Weber", "Felix Moreau", "Grace Kim", "Hugo Silva"].slice(0, small ? 4 : 8);
  db.run("BEGIN");
  for (const [i, name] of people.entries()) insert(db, "users", { name, email: `${name.split(" ")[0].toLowerCase()}@mail.example`, password_hash: i < 5 ? `scrypt$${Math.floor(random() * 1e9).toString(36)}` : null, created_at: ago(90 - i * 6) });
  const products: [string, string, number, number, string, string?][] = [["mug-blue", "Blue mug", 9.5, 52, '["kitchen"]'], ["mug-red", "Red mug", 9.5, 3, '["kitchen","sale"]'], ["tee-s", "Logo tee", 19, 27, '["clothes"]', "S"], ["tee-m", "Logo tee", 19, 9, '["clothes"]', "M"], ["tote", "Tote bag", 14, 31, '["bags","cotton"]'], ["poster", "City poster", 24, 8, '["paper"]']];
  for (const [sku, name, price, stock, tags, size] of products) insert(db, "products", { sku, name, price, stock, tags, size: size ?? null });
  for (const [code, percent, active] of [["SPRING", 10, 0], ["WINTER", 15, 1], ["HELLO", 5, 1]]) insert(db, "coupons", { code, percent, active });
  const count = small ? 14 : 46;
  for (let i = 0; i < count; i++) {
    const items = products.filter(() => random() < 0.32).slice(0, 3).map((p) => ({ p, n: 1 + Math.floor(random() * 3) }));
    if (!items.length) items.push({ p: pick(products), n: 1 });
    const total = Math.round(items.reduce((sum, { p, n }) => sum + p[2] * n, 0) * 100) / 100;
    const id = insert(db, "orders", { user_id: 1 + Math.floor(random() * people.length), coupon_code: random() < 0.35 ? pick(["SPRING", "WINTER", "HELLO"]) : null, status: i > count - 5 ? pick(["new", "paid"]) : pick(["paid", "sent", "sent", "sent", "returned"]), total, created_at: ago((count - i) * 1.3), ...(channel && { channel: random() < 0.8 ? "web" : "phone" }) });
    for (const { p, n } of items) insert(db, "order_items", { order_id: id, sku: p[0], quantity: n });
  }
  for (let i = 1; i < 5; i++) insert(db, "sessions", { user_id: i, device: pick(["Firefox, Linux", "Safari, iPhone", "Chrome, Mac"]) });
  for (const [u, s] of [[1, "tote"], [1, "poster"], [2, "mug-red"], [3, "tote"], [4, "tee-m"]]) insert(db, "wishes", { user_id: u, sku: s });
  db.run("COMMIT");
}
const BLOG = `CREATE TABLE authors (id INTEGER PRIMARY KEY AUTOINCREMENT, name VARCHAR(80) NOT NULL, bio TEXT);
CREATE TABLE posts (id INTEGER PRIMARY KEY AUTOINCREMENT, author_id INTEGER NOT NULL REFERENCES authors(id), title VARCHAR(200) NOT NULL, body TEXT, published BOOLEAN DEFAULT 0, created DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE comments (id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, text TEXT NOT NULL);
CREATE TABLE tags (name TEXT PRIMARY KEY);
CREATE TABLE posts_tags (post_id INTEGER NOT NULL REFERENCES posts(id), tag TEXT NOT NULL REFERENCES tags(name), PRIMARY KEY (post_id, tag));`;
function open(id: string): Sql {
  const d = dbOf(id), k = key(id);
  if (d.db) return d.db;
  const db = (d.db = new lib.Database());
  if (d.loose) {
    db.exec(BLOG);
    keys(db, true);
    for (const name of ["Ines Prat", "Tom Hale", "Yuki Mori"]) insert(db, "authors", { name });
    for (const name of ["life", "travel", "food"]) insert(db, "tags", { name });
    for (const [i, title] of ["Hello", "On bikes", "Winter soup", "A new desk", "Slow trains", "Small maps"].entries()) { insert(db, "posts", { author_id: 1 + (i % 3), title, body: `${title}, in a few words.`, published: i < 5 ? 1 : 0 }); insert(db, "posts_tags", { post_id: i + 1, tag: ["life", "travel", "food"][i % 3] }); }
    for (let i = 0; i < 11; i++) insert(db, "comments", { post_id: 1 + ((i * 5) % 6), text: ["Nice!", "Thanks for this", "Where was it?"][i % 3] });
    return db;
  }
  const f = folderOf(id), older = k === "other" || k === "old";
  if (older || ["local", "test", "existing"].includes(k)) {
    const past = k === "local" || k === "existing";
    migrate(db, past || older ? [FIRST] : f.migrations);
    fill(db, k !== "local" && k !== "existing");
    if (past) {
      // Backups from before today, without what came later.
      const copy = new lib.Database(db.export()), now = Date.now(), without = (days: number) => { const b = new lib.Database(copy.export()); keys(b, true); b.run("DELETE FROM orders WHERE created_at > ?", [stamp(now - days * DAY)]); return b; };
      const nine = without(9), two = without(2.2);
      d.saved = [{ name: "b2", at: now - 2.2 * DAY, why: "Before add-orders-channel", auto: true, bytes: two.export() }, { name: "b1", at: now - 9 * DAY, why: "By hand", auto: false, bytes: nine.export() }];
      const day = without(1.3); migrate(day, f.migrations);
      d.saved.unshift({ name: "b3", at: now - 1.3 * DAY, why: "Once a day", auto: true, bytes: day.export() });
      migrate(db, f.migrations);
      keys(db, true); db.run("UPDATE orders SET channel = 'phone' WHERE id % 5 = 0"); 
      const latest = new lib.Database(d.saved[0].bytes); latest.run("UPDATE orders SET channel = 'phone' WHERE id % 5 = 0"); d.saved[0].bytes = latest.export();
    }
    if (k === "test") {
      // What a program that does not check could leave behind.
      keys(db, false); db.run("PRAGMA ignore_check_constraints = ON");
      db.run("UPDATE orders SET user_id = 97 WHERE id = 3"); db.run("UPDATE orders SET status = 'lost' WHERE id = 6");
      db.run("PRAGMA ignore_check_constraints = OFF");
    }
    keys(db, true);
  } else if (f.migrations.length) migrate(db, f.migrations);
  return db;
}
const ranIn = (db: Sql) => new Map<string, string>(tablesHas(db, "migrations") ? rows(db, "SELECT name, at FROM migrations").map((r) => [r.name, r.at]) : []);
const tablesHas = (db: Sql, name: string) => !!one(db, "SELECT 1 FROM sqlite_schema WHERE name = ?", [name]);
const pendingIn = (id: string, db: Sql) => { const d = dbOf(id); if (d.loose) return []; const ran = ranIn(db); return folderOf(id).migrations.filter((m) => !ran.has(m.name)); };

let nth = 0;
const keep = (id: string, why: string, auto = true) => {
  const d = dbOf(id), o = optionsOf(d);
  if ((d.copy && auto) || (o.before === "off" && /^Before (?!a restore|rows)/.test(why))) return;
  (d.saved ??= []).unshift({ name: `s${++nth}`, at: Date.now(), why, auto, bytes: bytesOf(open(id)) });
  let left = o.keep ?? 10;
  d.saved = d.saved.filter((b) => !b.auto || left-- > 0);
};
/** Each row, by its table and key. */
const rowsIn = (db: Sql) => new Map(modelOf(db).flatMap((t) => list(db, `SELECT ${keyList(t)}, * FROM ${q(t.name)}`).map((r) => { const n = keysOf(t).length; return [`${t.name} ${JSON.stringify(r.slice(0, n))}`, JSON.stringify(r.slice(n))] as [string, string]; })));
const keysOf = (t: Table) => { const k = t.fields.filter((f) => f.key).map((f) => q(f.name)); return k.length ? k : ["rowid"]; };
const keyList = (t: Table) => keysOf(t).join(", ");
const whereKey = (t: Table) => keysOf(t).map((k) => `${k} IS ?`).join(" AND ");
const cell = (v: any) => (v === null || v === undefined ? null : v instanceof Uint8Array ? { text: `0x${[...v.slice(0, 32)].map((b) => b.toString(16).padStart(2, "0")).join("")}`, size: v.length, binary: true } : String(v));
const typed = (m: Model, t: Table, name: string, text: string | null) => {
  if (text === null) return null;
  const plain = infoOf(m, t, t.fields.find((f) => f.name === name)!).plain;
  return (plain === "number" || plain === "boolean") && text.trim() !== "" && !Number.isNaN(Number(text)) ? Number(text) : text;
};
const fixed = (id: string, db: Sql) => (optionsOf(dbOf(id)).readOnly ? "Read only, by its Settings" : pendingIn(id, db).length ? "Read only: a migration is pending" : null);
const writable = (id: string) => { const db = open(id), no = fixed(id, db); if (no) wrong(`${no}.`); keys(db, optionsOf(dbOf(id)).foreignKeys); return db; };
/** All of it, or nothing. */
export const together = <T,>(db: Sql, work: () => T): T => { db.run("SAVEPOINT work"); try { const answer = work(); db.run("RELEASE work"); return answer; } catch (e) { db.run("ROLLBACK TO work"); db.run("RELEASE work"); throw e; } };

const plainPlan = (text: string, sql: string, detail: string) => {
  const full = (n: string) => new RegExp(`\\b(\\w+)\\s+(?:AS\\s+)?${n}\\b`, "i").exec(sql.replace(/\b(ON|WHERE|SELECT|JOIN|FROM|AND|OR|BY|AS)\b/gi, "\n$1\n")) ?? undefined, name = (n: string) => { const m = full(n); return m && !/^(on|where|select|join|from|and|or|by|as|left)$/i.test(m[1]) ? m[1] : n; };
  let m;
  if ((m = /^SEARCH (\w+) USING INTEGER PRIMARY KEY/.exec(detail))) return `Finds rows of ${name(m[1])} by the key`;
  if ((m = /^SEARCH (\w+) USING (?:COVERING )?INDEX sqlite_autoindex\w+ \((.*)\)/.exec(detail))) return `Finds rows of ${name(m[1])} by ${m[2].replace(/[=<>]+\?/g, "")}`;
  if ((m = /^SEARCH (\w+) USING AUTOMATIC .*\((.*)\)/.exec(detail))) return `Makes an index of ${name(m[1])} by ${m[2].replace(/[=<>]+\?/g, "")} just for this query`;
  if ((m = /^SEARCH (\w+) USING (?:COVERING )?INDEX (\w+) \((.*)\)/.exec(detail))) return `Finds rows of ${name(m[1])} by ${m[3].replace(/[=<>]+\?/g, "")}, with the index ${m[2]}`;
  if ((m = /^SCAN (\w+) USING (?:COVERING )?INDEX (\w+)/.exec(detail))) return `Reads all of ${name(m[1])}, in the order of the index ${m[2]}`;
  if ((m = /^SCAN (\w+)/.exec(detail))) return `Reads every row of ${name(m[1])}`;
  if ((m = /^USE TEMP B-TREE FOR (.*)/.exec(detail))) return `Sorts the rows for ${m[1]}`;
  if ((m = /^(?:CO-ROUTINE|MATERIALIZE) (.*)/.exec(detail))) return `Works out ${m[1]} first`;
  return text;
};
export const planOf = (db: Sql, sql: string, values: any = undefined) => {
  let all: any[] = [];
  try { all = rows(db, `EXPLAIN QUERY PLAN ${sql}`, values); } catch { return []; }
  const depth = new Map<number, number>([[0, -1]]);
  return all.map((r) => { const d = (depth.get(r.parent) ?? -1) + 1; depth.set(r.id, d); return { depth: d, text: r.detail, about: plainPlan(r.detail, sql, r.detail), slow: (/^SCAN \w+$/.test(r.detail) && /\bWHERE\b/i.test(sql) && !/\bJOIN\b/i.test(sql)) || /AUTOMATIC/.test(r.detail) }; });
};
export const usedBy = (db: Sql, sql: string, values: any) => {
  const used: Record<string, "read" | "changed"> = {}, pages = new Map(rows(db, "SELECT rootpage, tbl_name FROM sqlite_schema").map((r) => [r.rootpage, r.tbl_name]));
  try { for (const r of rows(db, `EXPLAIN ${sql}`, values)) { const n = pages.get(r.p2); if (n && n !== "migrations" && /^Open(Read|Write)$/.test(r.opcode)) if (used[n] !== "changed") used[n] = r.opcode === "OpenWrite" ? "changed" : "read"; } } catch { /* Not one that has a program. */ }
  return used;
};
export const writes = (sql: string) => { const t = sql.replace(/--.*|\/\*[\s\S]*?\*\//g, " ").replace(/'(?:[^']|'')*'/g, "''").trim(); return (/^(INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|VACUUM|REINDEX|ANALYZE|ATTACH|DETACH)\b/i.exec(t) ?? (/^WITH\b/i.test(t) ? /\b(INSERT|UPDATE|DELETE|REPLACE)\b/i.exec(t) : /^PRAGMA\b.*=/i.test(t) ? ["", "PRAGMA"] : null))?.[1]?.toUpperCase(); };

const show = (k: string) => { DATABASES[k].hidden = false; DATABASES[k].at = at; return { id: `lite-${k}` }; };
const calls_: Record<string, (a: any) => unknown> = {
  find: () => (project === "empty" ? null : { file: folders[project].main }),
  databases: () => Object.entries(DATABASES).filter(([k, d]) => !d.hidden && d.at === at && !(k === "none" && Object.values(DATABASES).some((o) => o !== d && !o.hidden && o.at === at)))
    .map(([k, d]) => ({ id: `lite-${k}`, name: optionsOf(d).name || d.file || "db/local.db", detail: k === "none" ? "not created yet" : d.copy ? "copy" : d.loose ? "other tables" : "", copy: !!d.copy, main: k !== "none" && !d.copy && !d.loose && d.file === folders[d.folder].main })),
  project: ({ id }) => {
    const d = dbOf(id), f = folderOf(id), none = !d.file, db = none ? undefined : open(id), ran = db && !d.loose ? ranIn(db) : new Map<string, string>(), behind = none || (!d.loose && f.migrations.some((m) => !ran.has(m.name)));
    save(id);
    const shown = behind ? made(f) : db;
    const page = db ? one(db, "PRAGMA page_size") : 0;
    return { model: read(shown, d.loose ? d.places! : f.places), views: viewsIn(shown), migrations: d.loose ? [] : f.migrations.map((m) => ({ name: m.name, file: `${f.paths.migrations}/${m.name}.sql`, at: ran.has(m.name) ? Date.parse(`${ran.get(m.name)!.replace(" ", "T")}Z`) : null })),
      undo: !!d.back, database: d.file, host: d.host ?? "", loose: !!d.loose, main: !d.copy && !none && d.file === f.main, own: folders[project].migrations.length > 0, copy: d.copy, ahead: !!d.copy && !d.loose && f.migrations.length > d.from!, paths: f.paths, options: optionsOf(d),
      size: db ? page * one(db, "PRAGMA page_count") : 0, free: db ? page * one(db, "PRAGMA freelist_count") : 0, version: one(shown, "SELECT sqlite_version()") };
  },
  tables: ({ id }) => {
    if (!dbOf(id).file) return [];
    const db = open(id), m = modelOf(db), info = m.map((t) => ({ name: t.name, view: false, count: one(db, `SELECT count(*) FROM ${q(t.name)}`), fields: t.fields.map((f) => infoOf(m, t, f)),
      incoming: m.flatMap((o) => o.fields.filter((f) => f.ref === t.id && keyField(t)).map((f) => ({ table: o.name, field: f.name, column: keyField(t)!.name, onDelete: f.onDelete }))) }));
    const views = viewsIn(db).map((v) => {
      const first = rows(db, `SELECT * FROM ${q(v.name)} LIMIT 1`)[0] ?? {};
      return { name: v.name, view: true, count: one(db, `SELECT count(*) FROM ${q(v.name)}`), incoming: [], fields: rows(db, `PRAGMA table_info(${q(v.name)})`).map((c) => ({ name: c.name, type: String(c.type).toLowerCase(), optional: true, key: false, plain: /INT|REAL/i.test(c.type) || typeof first[c.name] === "number" ? "number" : "text" })) };
    });
    return [...info, ...views];
  },
  rows: ({ id, page: { table: name, where, order, offset } }) => {
    const db = open(id), view = viewsIn(db).some((v) => v.name === name), t = view ? undefined : table(db, name).t, begin = performance.now();
    if (statements(where).length > 1) wrong("A condition cannot have a semicolon.");
    const own = t ? keysOf(t) : [], by = order || (t && own.length === 1 && t.fields.some((f) => f.key && f.kind === "integer") ? `${own[0]} DESC` : "");
    const sql = `SELECT *\nFROM ${q(name)}${where.trim() ? `\nWHERE ${where.trim()}` : ""}${by ? `\nORDER BY ${by.replaceAll("`", '"')}` : ""}`;
    const s = db.prepare(sql.replace("SELECT *", `SELECT ${[...own, "*"].join(", ")}`) + ` LIMIT 101 OFFSET ${offset}`), all: any[] = [], names = s.getColumnNames().slice(own.length);
    try { while (s.step()) all.push(s.get()); } finally { s.free(); }
    const plan = where.trim() ? planOf(db, sql)[0]?.text ?? "" : "", m = /^SEARCH \w+ USING (?:COVERING )?INDEX (\w+)/.exec(plan);
    return { rows: all.slice(0, 100).map((r) => ({ key: t ? JSON.stringify(r.slice(0, own.length)) : JSON.stringify([offset + all.indexOf(r)]), values: Object.fromEntries(names.map((n: string, i: number) => [n, cell(r[own.length + i])])) })), more: all.length > 100, took: Math.max(1, Math.round(performance.now() - begin)),
      how: !plan ? "" : /PRIMARY KEY/.test(plan) || (m && /^sqlite_autoindex/.test(m[1])) ? "by key" : m ? `index ${m[1]}` : /^SCAN/.test(plan) ? "reads every row" : "", fixed: view ? "A view only reads other tables" : fixed(id, db), sql: `${sql}\nLIMIT 100;` };
  },
  save: ({ id, table: name, changes }) => {
    const db = writable(id), { m, t } = table(db, name);
    together(db, () => { for (const { key: k, cells } of changes) for (const { column, value, before } of cells) {
      db.run(`UPDATE ${q(name)} SET ${q(column)} = ? WHERE ${whereKey(t)} AND ${q(column)} IS ?`, [typed(m, t, column, value), ...JSON.parse(k), typed(m, t, column, before && typeof before === "object" ? before.text : before)]);
      if (!db.getRowsModified()) wrong(`Another program changed ${column} of ${name} ${JSON.parse(k).join(" / ")}. Discard this change to see its value.`);
    } });
  },
  insert: ({ id, table: name, cells }) => {
    const db = writable(id), { m, t } = table(db, name), row = Object.fromEntries(Object.entries(cells).map(([n, v]) => [n, typed(m, t, n, v as string)]));
    const rowid = insert(db, name, row);
    return JSON.stringify(list(db, `SELECT ${keyList(t)} FROM ${q(name)} WHERE rowid = ${rowid}`)[0]);
  },
  refs: ({ id, table: name, key: k }) => {
    const db = open(id), { m, t } = table(db, name), own = keyField(t);
    if (!own) return [];
    const [v] = JSON.parse(k);
    return m.flatMap((o) => o.fields.filter((f) => f.ref === t.id).map((f) => ({ table: o.name, field: f.name, count: one(db, `SELECT count(*) FROM ${q(o.name)} WHERE ${q(f.name)} = ?`, [v]), where: `${q(f.name)} = ${typeof v === "number" ? v : lit(v)}` })));
  },
  try_delete: ({ id, table: name, key: k }) => {
    const db = writable(id), { m, t } = table(db, name), count = () => m.map((o) => one(db, `SELECT count(*) FROM ${q(o.name)}`) as number);
    const loose = m.flatMap((o) => o.fields.filter((f) => f.onDelete === "SET NULL").map((f) => ({ table: o.name, sql: `SELECT count(*) FROM ${q(o.name)} WHERE ${q(f.name)} IS NULL` }))), empty = () => loose.map((l) => one(db, l.sql) as number);
    const a = count(), b = empty();
    db.run("SAVEPOINT try");
    try {
      db.run(`DELETE FROM ${q(name)} WHERE ${whereKey(t)}`, JSON.parse(k));
      const c = count(), d = empty();
      return { stopped: "", gone: m.map((o, i) => ({ table: o.name, count: a[i] - c[i] - (o.name === name ? 1 : 0) })).filter((x) => x.count > 0), emptied: loose.map((l, i) => ({ table: l.table, count: d[i] - b[i] })).filter((x) => x.count > 0) };
    } catch (e) {
      if (!/FOREIGN KEY/.test(String(e))) throw e;
      const own = keyField(t), by = own ? m.flatMap((o) => o.fields.filter((f) => f.ref === t.id && (f.onDelete === "" || f.onDelete === "RESTRICT")).map((f) => ({ name: `${o.name}.${f.name}`, n: one(db, `SELECT count(*) FROM ${q(o.name)} WHERE ${q(f.name)} = ?`, JSON.parse(k)) as number }))).filter((x) => x.n) : [];
      return { gone: [], emptied: [], stopped: by.length ? `It cannot be deleted while ${by.map((x) => `${x.n} ${x.n === 1 ? "row needs" : "rows need"} it, by ${x.name}`).join(", and ")}. The relation says so, and you can change it in the diagram.` : "It cannot be deleted, because a row that would go with it is needed by another." };
    } finally { db.run("ROLLBACK TO try"); db.run("RELEASE try"); }
  },
  delete: ({ id, table: name, key: k }) => { const db = writable(id), { t } = table(db, name); db.run(`DELETE FROM ${q(name)} WHERE ${whereKey(t)}`, JSON.parse(k)); },
  names: ({ id, table: name }) => {
    const db = open(id);
    if (viewsIn(db).some((v) => v.name === name)) return [];
    const { t } = table(db, name), k = keyField(t), label = t.fields.find((f) => /^(name|title|email)$/.test(f.name));
    return k ? rows(db, `SELECT ${q(k.name)} AS id, ${label ? q(label.name) : "''"} AS name FROM ${q(name)} ORDER BY 1 ${k.kind === "integer" ? "DESC" : ""} LIMIT 100`).map((r) => ({ id: String(r.id), name: String(r.name) })) : [];
  },
  run: ({ id, text, values, write }) => {
    const db = open(id), all = statements(text).map((s) => text.slice(s.from, s.to).replace(/;\s*$/, "")), call = all.map(writes).find(Boolean), begin = performance.now();
    if (!all.length) wrong("There is no statement to run.");
    if (call) { if (/VACUUM|ATTACH|DETACH/.test(call)) wrong(`The mock does not run ${call}.`); if (fixed(id, db)) wrong(`${fixed(id, db)}.`); if (!write) throw { kind: "writes", call }; }
    keys(db, optionsOf(dbOf(id)).foreignKeys);
    const used: Record<string, "read" | "changed"> = {};
    let answer: { names: string[]; all: any[][] } | undefined, changedRows = 0, plan: any[] = [];
    const bind = (sql: string) => { const names = [...new Set(sql.replace(/'(?:[^']|'')*'/g, "''").match(/[:@$]\w+/g) ?? [])]; return names.length ? Object.fromEntries(names.map((n) => { const v = values[n] ?? ""; return [n, v === "" ? null : Number.isNaN(Number(v)) ? v : Number(v)]; })) : undefined; };
    together(db, () => { for (const sql of all) {
      const v = bind(sql);
      plan = planOf(db, sql, v);
      for (const [n, how] of Object.entries(usedBy(db, sql, v))) if (used[n] !== "changed") used[n] = how;
      const s = db.prepare(sql);
      try { if (v) s.bind(v); const names = s.getColumnNames(), found: any[][] = []; while (s.step()) found.push(s.get()); if (names.length) answer = { names, all: found }; else if (writes(sql)) answer = undefined; if (/^(INSERT|UPDATE|DELETE|REPLACE|WITH)/i.test(writes(sql) ?? "")) changedRows += db.getRowsModified(); } finally { s.free(); }
    } });
    const { names = [], all: found = [] } = answer ?? {};
    return { rows: answer ? { columns: names.map((name, i) => ({ name, number: found.some((r) => r[i] !== null) && found.every((r) => r[i] === null || typeof r[i] === "number"), editable: false })), rows: found.slice(0, 1000).map((r) => r.map(cell)), keys: [], more: found.length > 1000, affected: null, took: 1, fixed: null } : null,
      json: JSON.stringify(found.map((r) => Object.fromEntries(names.map((n, i) => [n, r[i] instanceof Uint8Array ? cell(r[i]) : r[i]]))), null, 2), changed: changedRows, took: Math.max(1, Math.round(performance.now() - begin)), plan, used };
  },
  place: ({ id, places }) => { const d = dbOf(id); if (d.loose) d.places = { ...d.places, ...places }; else folderOf(id).places = { ...folderOf(id).places, ...places }; save(id); },
  check: ({ id, model }) => {
    const db = open(id), out: Record<string, any> = {};
    for (const s of diff(read(db, {}), model)) {
      const a = (out[s.id] = { rows: 0, bad: 0, values: [] as string[] });
      if (!s.rowsOf) continue;
      a.rows = one(db, `SELECT count(*) FROM ${q(s.rowsOf)}`);
      if (!s.bad) continue;
      // It may refer to a table that is new too.
      try { a.bad = one(db, `SELECT count(*) FROM ${q(s.rowsOf)} WHERE ${s.bad}`); } catch { a.bad = a.rows; continue; }
      if (s.value) a.values = list(db, `SELECT DISTINCT ${s.value} FROM ${q(s.rowsOf)} WHERE (${s.bad}) AND ${s.value} IS NOT NULL LIMIT 3`).map((r) => String(r[0]));
    }
    return out;
  },
  apply: async ({ id, name, code, places }) => {
    await new Promise((r) => setTimeout(r, 300));
    const db = writable(id), d = dbOf(id), f = folderOf(id), before = { bytes: bytesOf(db), migrations: f.migrations }, begin = performance.now();
    (window as any).ran = code;
    try {
      if (d.loose) { keys(db, false); together(db, () => { db.exec(code); whole(db); }); keys(db, true); } else migrate(db, [...f.migrations, { name, text: code }]);
    } catch (e) { d.db = new lib.Database(before.bytes); keys(d.db, true); throw e; }
    const after = d.db;
    d.db = new lib.Database(before.bytes); keep(id, `Before ${name.replace(/^[\d-]+--\d+--/, "")}`); d.db = after;
    if (d.loose) d.places = places; else f.places = places, f.migrations = [...f.migrations, { name, text: code }];
    d.back = optionsOf(d).before === "off" ? undefined : before;
    save(id);
    return { took: Math.max(1, Math.round(performance.now() - begin)) };
  },
  undo: ({ id }) => { const d = dbOf(id); if (!d.back) return; d.db = new lib.Database(d.back.bytes); keys(d.db, true); folderOf(id).migrations = d.back.migrations; d.back = undefined; save(id); },
  migrate: async ({ id }) => { await new Promise((r) => setTimeout(r, 400)); keep(id, "Before a migration"); migrate(open(id), folderOf(id).migrations); },
  choose: async ({ id, choice }) => {
    await new Promise((r) => setTimeout(r, 250));
    if (choice.create !== undefined) {
      const name = choice.create.trim(), file = /\.\w+$/.test(name) ? name : `${name}.db`;
      if (!name || Object.values(DATABASES).some((d) => d.file === file && !d.hidden && d.at === at)) wrong(`${file} already exists. Open it from the list.`);
      const k = `made${Object.keys(DATABASES).length}`;
      DATABASES[k] = { folder: project, at, file };
      return show(k);
    }
    const name = choice.path.split("/").at(-1);
    if (name === "notes.db") wrong(`${choice.path} is not an SQLite database, or it is encrypted.`);
    if (name === "cache.db") wrong(`${choice.path} is a Deno KV database. Open it with Deno KV, where its keys and values can be read.`);
    if (name === "blog.db") { DATABASES.blog.folder = project; return show("blog"); }
    return show(name === "shop-2025.db" ? "old" : "test");
  },
  adopt: ({ id }) => {
    const d = dbOf(id), db = open(id), m = read(db, d.places!), first = { name: "2026-12-23--001--first", text: rows(db, "SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type = 'view', rowid").map((r) => `${r.sql};\n`).join("\n") };
    db.run("CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
    db.run("INSERT INTO migrations (name) VALUES (?)", [first.name]);
    folders[project] = { migrations: [first], places: Object.fromEntries(m.map((t) => [t.name, [t.x, t.y]])), main: d.file, paths: PATHS };
    d.loose = false; d.folder = project; save(id);
  },
  default: ({ id }) => { folderOf(id).main = dbOf(id).file; save(id); },
  forget: ({ id }) => { dbOf(id).hidden = true; },
  copy: ({ id, backup }) => {
    const d = dbOf(id), b = d.saved?.find((b) => b.name === backup), db = new lib.Database(b?.bytes ?? bytesOf(open(id))), f = folderOf(id), ran = ranIn(db), k = `copy${++nth}`, all = b ? f.migrations.filter((m) => ran.has(m.name)) : f.migrations;
    keys(db, true);
    folders[k] = { ...f, migrations: all, places: { ...f.places } };
    DATABASES[k] = { folder: k, at: d.at, db, copy: d.file, loose: d.loose, places: d.places && { ...d.places }, from: b ? Infinity : all.length, file: b ? `${d.file}, ${new Date(b.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : `Copy of ${d.file}` };
    return `lite-${k}`;
  },
  keep: ({ id }) => {
    const d = dbOf(id), of = Object.keys(DATABASES).find((k) => !DATABASES[k].copy && DATABASES[k].file === d.copy && DATABASES[k].at === d.at)!, f = folderOf(id), to = folders[DATABASES[of].folder];
    to.migrations = f.migrations; to.places = { ...f.places }; d.from = f.migrations.length; save(of);
    return `lite-${of}`;
  },
  backups: ({ id }) => {
    const d = dbOf(id);
    if (!d.file) return [];
    const now = rowsIn(open(id));
    return (d.saved ?? []).map((b) => { const then = rowsIn(new lib.Database(b.bytes)); return { name: b.name, at: b.at, why: b.why, size: b.bytes.length, rows: then.size, since: [...new Set([...now.keys(), ...then.keys()])].filter((k) => now.get(k) !== then.get(k)).length }; });
  },
  snapshot: async ({ id }) => { await new Promise((r) => setTimeout(r, 200)); keep(id, "By hand", false); },
  return: ({ id, name }) => { const d = dbOf(id), b = d.saved!.find((b) => b.name === name)!; keep(id, "Before a restore"); d.db = new lib.Database(b.bytes); keys(d.db, true); d.back = undefined; },
  drop: ({ id, name }) => { const d = dbOf(id); d.saved = d.saved!.filter((b) => b.name !== name); },
  test: async ({ id }) => {
    await new Promise((r) => setTimeout(r, 300));
    const db = open(id), d = dbOf(id), m = modelOf(db), begin = performance.now(), whole_ = one(db, "PRAGMA quick_check") as string, broken = /malformed|corrupt|page/i.test(whole_), pending = pendingIn(id, db), n = m.reduce((s, t) => s + (one(db, `SELECT count(*) FROM ${q(t.name)}`) as number), 0);
    const rowOf = (t: Table, r: any[], text: string) => { const ks = keysOf(t); return { table: t.name, where: ks.map((k, i) => `${k} = ${typeof r[i] === "number" ? r[i] : lit(String(r[i]))}`).join(" AND "), text: `${t.name} ${r.slice(0, ks.length).join(" / ")} ${text}` }; };
    const types = m.flatMap((t) => t.fields.flatMap((f) => { const part = partsOf(tablesIn(db).find((x) => x.name === t.name)!.sql).find((p) => p.replace(/^["`]/, "").startsWith(f.name)) ?? ""; return [...checksOf(part), ...(f.optional || f.key ? [] : [`${q(f.name)} IS NOT NULL`])].flatMap((c) => list(db, `SELECT ${keyList(t)}, ${q(f.name)} FROM ${q(t.name)} WHERE NOT (${c}) LIMIT 5`).map((r) => rowOf(t, r, r.at(-1) === null ? `has no ${f.name}.` : `has ${f.name} "${r.at(-1)}", which has to be ${c.replace(/^\w+ (?=IN|BETWEEN|[<>])/, "")}.`))); }));
    const lost = rows(db, "PRAGMA foreign_key_check").slice(0, 5).map((r) => { const t = m.find((t) => t.name === r.table)!, f = rows(db, `PRAGMA foreign_key_list(${q(r.table)})`).find((x) => x.id === r.fkid)!; const k = list(db, `SELECT ${keyList(t)}, ${q(f.from)} FROM ${q(t.name)} WHERE rowid = ${r.rowid}`)[0]; return rowOf(t, k, `refers to ${r.parent} ${k.at(-1)}, which is gone.`); });
    const refs = m.flatMap((t) => t.fields.filter((f) => f.kind === "ref").map((f) => ({ t, f }))), slow = refs.filter(({ t, f }) => !f.index && !(f.key && t.fields.filter((x) => x.key)[0] === f) && !t.more.some((s) => new RegExp(`\\(\\s*"?${f.name}\\b`).test(s)));
    const text = (x: Sql) => rows(x, "SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name <> 'migrations' ORDER BY name").map((r) => r.sql.replace(/\s+/g, " ")).join("\n"), same = d.loose || pending.length || text(db) === text(made(folderOf(id)));
    const check = (name: string, bad: any[], good: string) => ({ name, state: bad.length ? "bad" : "good", text: bad.length ? `${bad.length} ${bad.length === 1 ? "row does" : "rows do"} not fit.` : good, rows: bad.slice(0, 5) });
    return [
      { name: "File", state: broken ? "bad" : "good", text: broken ? whole_ : `Nothing is broken in it. ${n} rows, read in ${Math.max(1, Math.round(performance.now() - begin))} ms.`, rows: [] },
      d.loose ? { name: "Migrations", state: "off", text: "This file has none.", rows: [] } : { name: "Migrations", state: pending.length || !same ? "bad" : "good", text: pending.length ? "The project has newer ones. Run them in Tables." : same ? `All ${folderOf(id).migrations.length} ran, and the tables are as they leave them.` : "Something changed the tables without a migration, so other computers do not get it.", rows: [] },
      check("Rows fit their tables", types, "Every value is one that its column takes."),
      check("Relations", lost, refs.length ? "Every reference leads to a row." : "There are none."),
      { name: "Indexes", state: slow.length ? "off" : "good", text: slow.length ? `${slow.map(({ t, f }) => `${t.name}.${f.name}`).join(", ")} ${slow.length === 1 ? "has" : "have"} no index, so following ${slow.length === 1 ? "that relation" : "those relations"} reads the whole table.` : "Every relation has one.", rows: [] },
    ];
  },
  fill: ({ id, tables, count }) => {
    const db = writable(id), m = modelOf(db), word = () => pick(["amber", "birch", "cobalt", "dune", "ember", "fjord", "grove", "harbor"]), names = ["Ivy Chen", "Jonas Berg", "Kira Novak", "Leo Costa", "Maya Haddad", "Nils Vogt", "Olga Petrov", "Paul Mensah"];
    let total = 0;
    together(db, () => { for (const t of inOrder(m).filter((t) => tables.includes(t.name))) {
      const ids: Record<string, any[]> = {};
      for (const f of t.fields) if (f.ref) { const to = m.find((x) => x.id === f.ref)!; ids[f.name] = list(db, `SELECT ${q(keyField(to)!.name)} FROM ${q(to.name)}`).map((r) => r[0]); }
      for (let n = 0, tries = 0; n < count && tries < count * 6; tries++) {
        const who = pick(names), tail = Math.floor(random() * 1e6).toString(36), row: any = {};
        for (const f of t.fields) {
          if ((f.key && f.kind === "integer") || (f.optional && random() < 0.4) || (f.default && f.kind === "date")) continue;
          row[f.name] = f.ref ? pick(ids[f.name]) : f.kind === "choice" ? pick(f.options!) : f.kind === "boolean" ? Number(random() < 0.6) : f.kind === "date" ? stamp(Date.now() - random() * 30 * DAY) : f.kind === "integer" ? Math.ceil(random() * 20) : f.kind === "real" ? Math.ceil(random() * 900) / 10 : f.kind === "json" ? JSON.stringify([word()]) : /email/.test(f.name) ? `${who.split(" ")[0].toLowerCase()}-${tail}@mail.example` : f.key || f.index === "unique" ? `${word()}-${tail}` : f.name === "name" && /user|author|people|customer/.test(t.name) ? who : `${word()} ${word()}`;
        }
        // A pair that is there already is tried again.
        try { insert(db, t.name, row); n++; total++; } catch (e) { if (tries === count * 6 - 1 && !n) throw e; }
      }
    } });
    return total;
  },
  compact: ({ id }) => { const db = writable(id), size = () => one(db, "PRAGMA page_count") * one(db, "PRAGMA page_size"), was = size(); db.run("VACUUM"); return was - size(); },
  set: ({ id, options }) => { const d = dbOf(id); d.options = { ...d.options, ...options }; },
  there: ({ path }) => disk.has(path),
  paths: ({ id, paths }) => {
    for (const p of Object.values(paths) as string[]) if (!/^[\w@-][\w.@-]*(\/[\w@-][\w.@-]*)*$/.test(p)) wrong(`${p} is not a path inside the project.`);
    if (paths.app && !/\.[jt]s$/.test(paths.app)) wrong("This has to be a .ts or .js file.");
    folderOf(id).paths = { ...folderOf(id).paths, ...paths }; save(id);
  },
  move: ({ id, path }) => {
    const d = dbOf(id), f = folderOf(id);
    if (!path || Object.values(DATABASES).some((o) => o !== d && o.file === path && !o.hidden && o.at === d.at)) wrong(`${path || "Nothing"} cannot be its name: there is one already.`);
    if (f.main === d.file) f.main = path;
    d.file = path; save(id);
  },
  empty: ({ id }) => { const db = writable(id); keep(id, "Before rows were deleted"); keys(db, false); for (const t of tablesIn(db)) db.run(`DELETE FROM ${q(t.name)}`); keys(db, true); },
  remove_file: ({ id }) => { dbOf(id).hidden = true; },
};
export const calls: Record<string, (a: any) => unknown> = Object.fromEntries(Object.entries(calls_).map(([name, f]) => [`sqlite_${name}`, async (a: any) => {
  await ready;
  try { return structuredClone(await f(a)); } catch (e) { if ((e as any)?.kind) throw e; return wrong(e); }
}]));
export const start = () => ready.then(() => save("local"));
