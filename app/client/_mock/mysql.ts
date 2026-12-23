// The mock's MySQL. The tables, their SQL and the migrations are what Brisa would write for MySQL; the rows are kept by an SQLite in memory that stands in for the server, so queries are translated for it.
import { arrange, box, defaultText, diff, inOrder, keyField, links, lit, newTable, q, schemaSql, settled, statementsOf, typeOf, typeText, viewsAfter, field as F, type Field, type Model, type Table, type View } from "../database/mysql/model";
import { statements } from "../database/mysql/language";
import * as L from "./lite/model";
import { disk, insert, keys, lib, list, one, pick, planOf, random, ready, rows, stamp, together, usedBy, writes } from "./sqlite";
import type { Env, MySetup } from "../database/mysql/api";

type Sql = any;
const DAY = 86400000;
const wrong = (message: unknown): never => { throw { kind: "message", message: message instanceof Error ? message.message : String(message) }; };
const dir = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
const from = (file: string, to: string) => { const a = dir(file).split("/").filter(Boolean), b = to.split("/"); while (a.length && b.length > 1 && a[0] === b[0]) a.shift(), b.shift(); return (a.length ? "../".repeat(a.length) : "./") + b.join("/"); };

// The tables of the made-up shop. Their ids are their names, so that each start has the same.
const T = (name: string, fields: (Partial<Field> & { name: string })[], x = 0, y = 0): Table => ({ ...newTable(name, x, y), id: name, fields: fields.map((f) => ({ ...F(f), id: `${name}.${f.name}` })) });
const id = { name: "id", kind: "integer" as const, key: true, auto: true }, now = { kind: "date" as const, default: "CURRENT_TIMESTAMP" };
const ref = (name: string, to: string, part: Partial<Field> = {}) => ({ name, kind: "ref" as const, ref: to, index: "index" as const, onDelete: "CASCADE" as const, ...part });
const CUSTOMERS: View = { name: "customers", sql: "SELECT users.id, users.name, COUNT(orders.id) AS orders, COALESCE(SUM(orders.total), 0) AS spent\nFROM users\nLEFT JOIN orders ON orders.user_id = users.id\nGROUP BY users.id" };
const PLACES: Record<string, [number, number]> = { users: [0, 60], coupons: [0, 330], orders: [340, 60], order_items: [680, 20], products: [1020, 90], sessions: [340, 360], wishes: [680, 250] };
const ONE: Model = settled([
  T("users", [id, { name: "name", size: "80" }, { name: "email", size: "120", index: "unique" }, { name: "password_hash", size: "60", optional: true }, { name: "created_at", ...now }]),
  T("coupons", [{ name: "code", size: "20", key: true }, { name: "percent", kind: "integer", check: "percent BETWEEN 1 AND 90" }, { name: "active", kind: "boolean", default: "1" }]),
  T("products", [{ name: "sku", size: "40", key: true }, { name: "name", size: "120" }, { name: "price", kind: "decimal", size: "10,2", check: "price >= 0" }, { name: "stock", kind: "integer", default: "0" }, { name: "tags", kind: "json", default: "'[]'" }, { name: "size", kind: "choice", options: ["S", "M", "L"], optional: true }]),
  T("orders", [id, ref("user_id", "users"), ref("coupon_code", "coupons", { optional: true, onDelete: "SET NULL" }), { name: "status", kind: "choice", options: ["new", "paid", "sent", "returned"], default: "'new'", index: "index" }, { name: "total", kind: "decimal", size: "10,2", check: "total >= 0" }, { name: "created_at", ...now }]),
  T("order_items", [id, ref("order_id", "orders"), ref("sku", "products", { onDelete: "RESTRICT" }), { name: "quantity", kind: "integer", default: "1", check: "quantity >= 1" }]),
  T("sessions", [id, ref("user_id", "users"), { name: "device", size: "80" }]),
  T("wishes", [ref("user_id", "users", { key: true, index: "" }), ref("sku", "products", { key: true })]),
]);
const TWO: Model = settled(ONE.map((t) => t.name === "orders" ? { ...t, fields: [...t.fields, { ...F({ name: "channel", kind: "choice", options: ["web", "phone"], default: "'web'" }), id: "orders.channel" }] } : t.name === "products" ? { ...t, fields: [...t.fields, { ...F({ name: "updated_at", ...now, touch: true }), id: "products.updated_at" }] } : t));
const BLOG: Model = settled(arrange([
  T("authors", [id, { name: "name", size: "80" }, { name: "bio", kind: "long", optional: true }]),
  T("posts", [id, ref("author_id", "authors", { onDelete: "RESTRICT" }), { name: "title", size: "200" }, { name: "body", kind: "long", optional: true }, { name: "published", kind: "boolean", default: "0" }, { name: "created", ...now }]),
  T("comments", [id, ref("post_id", "posts"), { name: "text", kind: "long" }]),
  T("tags", [{ name: "name", size: "40", key: true }]),
  T("posts_tags", [ref("post_id", "posts", { key: true, index: "" }), ref("tag", "tags", { key: true })]),
]));

type Migration = { name: string; text: string; count: number; model: Model; views: View[]; answers: Record<string, string> };
const FIRST: Migration = { name: "2026-11-02--001--shop", text: schemaSql(ONE, [CUSTOMERS]), count: 8, model: ONE, views: [CUSTOMERS], answers: {} };
const SECOND_RUN = statementsOf(ONE, TWO, diff(ONE, TWO), {}, [CUSTOMERS]);
const SECOND: Migration = { name: "2026-12-21--001--add-orders-channel", text: `${SECOND_RUN.map((s) => s.sql).join("\n\n")}\n`, count: SECOND_RUN.length, model: TWO, views: [CUSTOMERS], answers: {} };

export type Paths = { migrations: string; app: string };
const PATHS: Paths = { migrations: "db/migrations", app: "db/mod.ts" };
const OPTIONS = { name: "", env: "local" as Env, readOnly: false, askName: false, limit: 30, refresh: null as number | null, wait: 5, confirm: "", before: "", daily: "", keep: null as number | null, most: 500 };
type Folder = { migrations: Migration[]; places: Record<string, [number, number]>; main: string; paths: Paths; set: boolean };
type Saved = { name: string; at: number; why: string; auto: boolean; was: Was };
type Was = { bytes: Uint8Array; model: Model; views: View[]; ran: [string, number][] };
type Server = { name: string; host: string; port: number; user: string; tls: string; ssh: any; version: string; keep: "none" | "keychain" | "file"; from: string; up: number; databases: Record<string, Model | "empty">; running: any[] };
type Db = { folder: string; at: string; server: string; database: string; fill: "big" | "small" | "blog" | "none" | "more"; hidden?: boolean; needs?: "password"; unset?: boolean; loose?: boolean; copy?: string; of?: string; from?: number; options?: Partial<typeof OPTIONS>; stopped?: any; db?: Sql; model: Model; views: View[]; ran: Map<string, number>; took?: Map<string, number>; gone?: { name: string; at: number; took: number }[]; changes?: number; places?: Folder["places"]; back?: Was & { migrations: Migration[] }; saved?: Saved[] };

const shop = (): Folder => ({ migrations: [FIRST, SECOND], places: { ...PLACES }, main: "local", paths: PATHS, set: true });
const folders: Record<string, Folder> = { shop: shop(), empty: { migrations: [], places: {}, main: "", paths: PATHS, set: false } };
const begin = Date.now(), slow = (id: number, user: string, from: string, what: string, state: string, ago: number) => ({ id, user, from, what, state, since: begin - ago * 1000 });
const SERVERS: Record<string, Server> = {
  local: { name: "Local", host: "localhost", port: 3306, user: "dev", tls: "not encrypted, as it is this computer", ssh: null, version: "MySQL 8.4.3", keep: "keychain", from: "compose.yml", up: 11520, databases: { shop: TWO, shop_test: TWO, playground: "empty" }, running: [slow(212, "dev", "the app", "SELECT p.name, SUM(i.quantity) AS bought FROM order_items i JOIN products p ON p.sku = i.sku GROUP BY p.sku", "Creating a temporary table", 3)] },
  staging: { name: "Staging", host: "db.staging.my-shop.example", port: 3306, user: "deploy", tls: "encrypted", ssh: { host: "gate", port: null, user: "", key: "" }, version: "MySQL 8.4.3", keep: "keychain", from: "", up: 1900800, databases: { shop: ONE }, running: [slow(8841, "emma", "10.0.4.17", "UPDATE orders SET status = 'sent' WHERE id = 12", "Holds orders, its transaction is open", 2460), slow(8907, "app", "10.0.4.3", "SELECT * FROM orders WHERE user_id = 3", "Waiting for table metadata lock", 12)] },
  production: { name: "Production", host: "db.my-shop.example", port: 3306, user: "readonly", tls: "encrypted, and its certificate is checked", ssh: { host: "gate", port: null, user: "", key: "" }, version: "MySQL 8.4.3", keep: "keychain", from: "", up: 5529600, databases: { shop: TWO }, running: [slow(77120, "report", "10.0.9.2", "SELECT DATE(created_at) AS day, SUM(total) FROM orders GROUP BY day", "Sorting the result", 48)] },
  old: { name: "Old blog", host: "mysql.old-host.example", port: 3306, user: "blog", tls: "encrypted", ssh: null, version: "MariaDB 10.6.18", keep: "none", from: "", up: 20736000, databases: { blog: BLOG }, running: [] },
};
const base = { model: [] as Model, views: [] as View[] };
const entry = (part: Partial<Db> & Pick<Db, "server" | "database">): Db => ({ folder: "shop", at: "shop", fill: "none", ran: new Map(), ...base, ...part });
const DATABASES: Record<string, Db> = {
  local: entry({ server: "local", database: "shop", fill: "big" }),
  "local:shop_test": entry({ server: "local", database: "shop_test", fill: "small", hidden: true, options: { name: "Local, test" } }),
  staging: entry({ server: "staging", database: "shop", fill: "small", options: { env: "staging" } }),
  production: entry({ server: "production", database: "shop", fill: "more", options: { env: "production", readOnly: true, askName: true, before: "off", daily: "off" } }),
  old: entry({ server: "old", database: "blog", fill: "blog", loose: true, needs: "password", places: {} }),
};
const key = (id: string) => id.replace(/^my-/, "");
const dbOf = (id: string) => DATABASES[key(id)] ?? wrong("This database is not in the list any more.");
const folderOf = (id: string) => folders[dbOf(id).folder];
const optionsOf = (d: Db) => ({ ...OPTIONS, ...d.options });
let project = "shop", at = "shop";
/** `setup` is the shop on a computer that has no connection yet. */
const fillOf = (m: Model | "empty") => (m === "empty" ? "none" : m === BLOG ? "blog" : "big") as Db["fill"];
export const inProject = (name: string) => { at = name; project = name === "empty" ? "empty" : "shop"; };
export const theProject = () => project;
export const queriesDir = () => `${dir(folders[project].paths.app)}queries`;

const appText = (f: Folder) => `/** Connects to MySQL, and runs the migrations that it does not have yet. */
import { readdirSync, readFileSync } from "node:fs";
import mysql from "npm:mysql2@^3/promise";

export const db = mysql.createPool({ uri: process.env.DATABASE_URL, namedPlaceholders: true });

const one = await db.getConnection();
try {
  // One app at a time, when several start together.
  const [[lock]] = await one.query("SELECT GET_LOCK(CONCAT(DATABASE(), '.migrations'), 60) AS mine");
  if (!lock.mine) throw new Error("Another app is still running the migrations");
  await one.query("CREATE TABLE IF NOT EXISTS migrations (name VARCHAR(200) PRIMARY KEY, step INT NOT NULL, at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
  const folder = new URL("${from(f.paths.app, f.paths.migrations)}/", import.meta.url);
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".sql")).sort()) {
    const name = file.slice(0, -4);
    const statements = readFileSync(new URL(file, folder), "utf8").split(/;\\s*(?:\\n|$)/).filter((s) => s.trim());
    const [[ran]] = await one.query("SELECT step FROM migrations WHERE name = ?", [name]);
    // MySQL keeps each statement as soon as it ran, so one that stopped goes on from there.
    for (let i = ran?.step ?? 0; i < statements.length; i++) {
      await one.query(statements[i]);
      await one.query("REPLACE INTO migrations (name, step) VALUES (?, ?)", [name, i + 1]);
    }
  }
} finally {
  await one.query("SELECT RELEASE_LOCK(CONCAT(DATABASE(), '.migrations'))");
  one.release();
}
`;
const COMPOSE = `services:
  db:
    image: mysql:8.4
    ports: ["3306:3306"]
    environment:
      MYSQL_DATABASE: shop
      MYSQL_USER: dev
      MYSQL_PASSWORD: dev
      MYSQL_ROOT_PASSWORD: dev
`;
let written = new Set<string>();
/** The files of the project, as Brisa would leave them. */
export const save = () => {
  const f = folders[project], all = new Set<string>(), put = (path: string, text: string) => { all.add(path); disk.write(path, text); }, main = DATABASES[f.main];
  put("compose.yml", COMPOSE);
  if (main) { const s = SERVERS[main.server]; put(".env", `DATABASE_URL=mysql://${s.user}:${s.host === "localhost" ? "dev" : "…"}@${s.host}:${s.port}/${main.database}${s.host === "localhost" ? "?allowPublicKeyRetrieval=true" : ""}\n`); }
  if (f.migrations.length) {
    for (const m of f.migrations) put(`${f.paths.migrations}/${m.name}.sql`, m.text);
    put(`${dir(f.paths.app)}diagram.json`, `{\n${Object.entries(f.places).map(([n, [x, y]]) => `  ${JSON.stringify(n)}: [${Math.round(x)}, ${Math.round(y)}]`).join(",\n")}\n}\n`);
    put(`${dir(f.paths.app)}.gitignore`, "backups/\n");
    if (f.paths.app !== PATHS.app || f.paths.migrations !== PATHS.migrations) put("brisa.json", `${JSON.stringify({ mysql: f.paths }, null, 2)}\n`);
    put(f.paths.app, appText(f));
  }
  for (const path of written) if (!all.has(path)) disk.remove(path);
  written = all;
};

// From MySQL to the SQLite that holds the rows.
const KIND: Record<Field["kind"], L.Kind> = { text: "text", long: "text", integer: "integer", big: "integer", decimal: "real", real: "real", boolean: "boolean", date: "date", day: "text", choice: "choice", json: "json", blob: "blob", ref: "ref" };
const toLite = (m: Model): L.Model => m.map((t) => ({ id: t.id, name: t.name, x: 0, y: 0, strict: true, more: [], fields: t.fields.map((f): L.Field => ({
  id: f.id, name: f.name, kind: KIND[f.kind], ref: f.ref, options: f.options, onDelete: f.onDelete, optional: f.optional, key: f.key, index: f.index, indexName: f.indexName,
  ...(f.default !== undefined && { default: f.kind === "day" ? f.default.replace("(CURRENT_DATE)", "CURRENT_DATE") : f.default }), ...(f.check && { check: tr(f.check) }),
})) }));
const outside = (sql: string, to: (part: string) => string) => sql.split(/('(?:[^'\\]|''|\\.)*'|"[^"]*"|`[^`]*`|--\s.*|\/\*[\s\S]*?\*\/)/).map((p, i) => (i % 2 ? p : to(p))).join("");
function tr(sql: string) {
  return outside(sql, (s) => s
    .replace(/(\bNOW\s*\(\)|\bCURDATE\s*\(\)|\bCURRENT_TIMESTAMP(?:\(\))?|\bCURRENT_DATE(?:\(\))?|[\w.]+)\s*([-+])\s*INTERVAL\s+(\d+)\s+(\w+)/gi, (_, a, sign, n, unit) => `${/date/i.test(a) && /CUR/i.test(a) ? "date" : "datetime"}(${/^(now|cur)/i.test(a) ? "'now'" : a}, '${sign}${n} ${unit.toLowerCase()}')`)
    .replace(/\b(NOW|CURRENT_TIMESTAMP)\s*\(\)/gi, "datetime('now')").replace(/\bCURDATE\s*\(\)/gi, "date('now')").replace(/\bIF\s*\(/g, "iif(").replace(/\bLEFT\s*\(/gi, "left_of(").replace(/\bTRUE\b/gi, "1").replace(/\bFALSE\b/gi, "0")
    .replace(/\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/gi, "ON CONFLICT DO UPDATE SET").replace(/\bVALUES\s*\((\w+)\)(?=\s*(?:,|;|$))/gi, "excluded.$1").replace(/\(\)\s*VALUES\s*\(\)/gi, "DEFAULT VALUES").replace(/#(.*)/g, "--$1"));
}
/** As MySQL would say it. */
const saidAs = (e: unknown, d: Db, sql = ""): string => {
  const t = e instanceof Error ? e.message : String((e as any)?.message ?? e); let m;
  const f = (table: string, column: string) => d.model.find((x) => x.name === table)?.fields.find((x) => x.name === column);
  if ((m = /no such column: (?:\w+\.)?(\S+)/.exec(t))) return `Unknown column '${m[1]}'`;
  if ((m = /no such table: (?:main\.)?(\S+)/.exec(t))) return `Table '${d.database}.${m[1]}' doesn't exist`;
  if ((m = /no such function: (\S+)/.exec(t))) return `The mock's stand-in for MySQL does not have ${m[1]}`;
  if ((m = /UNIQUE constraint failed: (\w+)\.(\w+)/.exec(t))) return `Duplicate entry for key '${m[1]}.${f(m[1], m[2])?.key ? "PRIMARY" : f(m[1], m[2])?.indexName ?? `${m[1]}_${m[2]}`}'`;
  if ((m = /NOT NULL constraint failed: (\w+)\.(\w+)/.exec(t))) return `Column '${m[2]}' cannot be null`;
  if ((m = /CHECK constraint failed: (\w+)/.exec(t))) { const all = d.model.flatMap((x) => x.fields).filter((x) => x.name === m![1]); return all.some((x) => x.kind === "choice") ? `Data truncated for column '${m[1]}': it only takes ${all.find((x) => x.kind === "choice")!.options!.join(", ")}` : `Check constraint '${all.find((x) => x.checkName)?.checkName ?? m[1]}' is violated`; }
  if (/FOREIGN KEY constraint/.test(t)) return /delete/i.test(sql) ? "Cannot delete a row that others refer to: a foreign key constraint fails" : "Cannot add or update a row: it refers to one that is not there";
  if ((m = /cannot store (\w+) value in (\w+) column (\w+)\.(\w+)/.exec(t))) return `Incorrect value for column '${m[4]}'`;
  if ((m = /near "([^"]*)": syntax error/.exec(t))) return `You have an error in your SQL syntax, near '${m[1]}'`;
  return t;
};

const fresh = (bytes?: Uint8Array): Sql => {
  const db = new lib.Database(bytes);
  db.create_function("regexp", (p: string, v: any) => (v === null ? null : Number(new RegExp(p).test(String(v)))));
  db.create_function("char_length", (v: any) => (v === null ? null : [...String(v)].length));
  db.create_function("left_of", (v: any, n: number) => (v === null ? null : String(v).slice(0, n)));
  db.create_function("json_quote_text", (v: any) => JSON.stringify(v));
  db.create_function("date_format", (v: any, f: string) => { if (v === null) return null; const d = new Date(String(v).replace(" ", "T") + (String(v).length > 10 ? "Z" : "")), two = (n: number) => String(n).padStart(2, "0"); const P: Record<string, string> = { Y: String(d.getUTCFullYear()), m: two(d.getUTCMonth() + 1), d: two(d.getUTCDate()), H: two(d.getUTCHours()), i: two(d.getUTCMinutes()), s: two(d.getUTCSeconds()), b: d.toLocaleString("en-US", { month: "short", timeZone: "UTC" }), M: d.toLocaleString("en-US", { month: "long", timeZone: "UTC" }) }; return f.replace(/%(\w)/g, (_, c) => P[c] ?? c); });
  for (const [name, from, n] of [["year", 0, 4], ["month", 5, 2], ["day", 8, 2], ["hour", 11, 2]] as const) db.create_function(name, (v: any) => (v === null ? null : Number(String(v).slice(from, from + n))));
  keys(db, true);
  return db;
};
const was = (d: Db): Was => { const bytes = d.db.export(); d.db = fresh(bytes); return { bytes, model: d.model, views: d.views, ran: [...d.ran] }; };
const put = (d: Db, w: Was) => { d.db = fresh(w.bytes); d.model = w.model; d.views = w.views; d.ran = new Map(w.ran); };

/** Changes the tables of a database, as the migration would. */
function step(d: Db, to: Model, answers: Record<string, string>, views?: View[]) {
  const db = d.db, a = toLite(d.model), b = toLite(to), wants = viewsAfter(d.model, to, d.views), steps = diff(d.model, to);
  const given = Object.fromEntries(Object.entries(answers).map(([k, v]) => { const f = to.flatMap((t) => t.fields).find((f) => f.id === k); return [k, /^(now|today)$/i.test(v) && f?.kind === "day" ? new Date().toISOString().slice(0, 10) : /^now(\(\))?$/i.test(v) ? "CURRENT_TIMESTAMP" : v]; }));
  keys(db, false);
  try {
    together(db, () => {
      for (const v of d.views) db.run(`DROP VIEW IF EXISTS ${q(v.name)}`);
      for (const s of steps) if (s.cut && s.rowsOf) { const o = d.model.flatMap((t) => t.fields).find((f) => f.id === s.id)!, f = to.flatMap((t) => t.fields).find((f) => f.id === s.id)!; db.run(`UPDATE ${q(s.rowsOf)} SET ${q(o.name)} = substr(${q(o.name)}, 1, ${/\d+/.exec(typeOf(to, f))?.[0] ?? 65535})`); }
      const code = L.migrationOf(a, b, L.diff(a, b), given);
      if (code) db.exec(code);
      const lost = rows(db, "PRAGMA foreign_key_check");
      if (lost.length) throw new Error(`${lost.length} ${lost.length === 1 ? "row" : "rows"} of ${lost[0].table} would refer to nothing in ${lost[0].parent}.`);
      for (const v of [...wants, ...(views ?? []).filter((v) => !wants.some((w) => w.name === v.name))]) try { db.run(`CREATE VIEW ${q(v.name)} AS ${tr(v.sql)}`); db.exec(`SELECT * FROM ${q(v.name)} LIMIT 0`); } catch (e) { throw new Error(`The view ${v.name} reads something that would be gone. ${saidAs(e, d)}. Change or drop it first.`); }
    });
  } finally { keys(db, true); }
  d.views = [...wants, ...(views ?? []).filter((v) => !wants.some((w) => w.name === v.name))];
  d.model = settled(to);
}
const migrate = (d: Db, all: Migration[], when = Date.now()) => { for (const m of all) if (!d.ran.has(m.name)) { step(d, m.model, m.answers, m.views); d.ran.set(m.name, when); } };

function fill(d: Db) {
  const { db } = d, small = d.fill === "small", now = Date.now(), ago = (days: number) => stamp(now - days * DAY - random() * DAY / 2);
  const people = ["Ana Ruiz", "Bo Larsen", "Chloe Martin", "Dev Patel", "Emma Weber", "Felix Moreau", "Grace Kim", "Hugo Silva"].slice(0, small ? 4 : 8);
  if (d.fill === "more") for (const a of ["Ivy", "Jonas", "Kira", "Leo", "Maya", "Nils", "Olga", "Paul", "Rosa", "Sami", "Tara", "Umar"]) for (const b of ["Chen", "Berg", "Novak", "Costa", "Haddad", "Vogt", "Petrov", "Mensah"]) people.push(`${a} ${b}`);
  db.run("BEGIN");
  for (const [i, name] of people.entries()) insert(db, "users", { name, email: `${i < 8 ? name.split(" ")[0].toLowerCase() : name.toLowerCase().replace(" ", ".")}@mail.example`, password_hash: i < 5 ? `scrypt$${Math.floor(random() * 1e9).toString(36)}` : null, created_at: ago(90 - (i % 15) * 6) });
  const products: [string, string, number, number, string, string?][] = [["mug-blue", "Blue mug", 9.5, 52, '["kitchen"]'], ["mug-red", "Red mug", 9.5, 3, '["kitchen","sale"]'], ["tee-s", "Logo tee", 19, 27, '["clothes"]', "S"], ["tee-m", "Logo tee", 19, 9, '["clothes"]', "M"], ["tote", "Tote bag", 14, 31, '["bags","cotton"]'], ["poster", "City poster", 24, 8, '["paper"]']];
  for (const [sku, name, price, stock, tags, size] of products) insert(db, "products", { sku, name, price, stock, tags, size: size ?? null });
  for (const [code, percent, active] of [["SPRING", 10, 0], ["WINTER", 15, 1], ["HELLO", 5, 1]]) insert(db, "coupons", { code, percent, active });
  const count = small ? 14 : d.fill === "more" ? 1240 : 46;
  for (let i = 0; i < count; i++) {
    const items = products.filter(() => random() < 0.32).slice(0, 3).map((p) => ({ p, n: 1 + Math.floor(random() * 3) }));
    if (!items.length) items.push({ p: pick(products), n: 1 });
    const total = Math.round(items.reduce((sum, { p, n }) => sum + p[2] * n, 0) * 100) / 100;
    const id = insert(db, "orders", { user_id: 1 + Math.floor(random() * people.length), coupon_code: random() < 0.35 ? pick(["SPRING", "WINTER", "HELLO"]) : null, status: i > count - 5 ? pick(["new", "paid"]) : pick(["paid", "sent", "sent", "sent", "returned"]), total, created_at: ago(((count - i) * 60) / count) });
    for (const { p, n } of items) insert(db, "order_items", { order_id: id, sku: p[0], quantity: n });
  }
  for (let i = 1; i < 5; i++) insert(db, "sessions", { user_id: i, device: pick(["Firefox, Linux", "Safari, iPhone", "Chrome, Mac"]) });
  for (const [u, s] of [[1, "tote"], [1, "poster"], [2, "mug-red"], [3, "tote"], [4, "tee-m"]]) insert(db, "wishes", { user_id: u, sku: s });
  db.run("COMMIT");
}
function open(id: string): Sql {
  const d = dbOf(id), k = key(id);
  if (d.db) return d.db;
  d.db = fresh();
  if (d.fill === "blog") {
    step(d, BLOG, {});
    const db = d.db;
    for (const name of ["Ines Prat", "Tom Hale", "Yuki Mori"]) insert(db, "authors", { name });
    for (const name of ["life", "travel", "food"]) insert(db, "tags", { name });
    for (const [i, title] of ["Hello", "On bikes", "Winter soup", "A new desk", "Slow trains", "Small maps"].entries()) { insert(db, "posts", { author_id: 1 + (i % 3), title, body: `${title}, in a few words.`, published: i < 5 ? 1 : 0 }); insert(db, "posts_tags", { post_id: i + 1, tag: ["life", "travel", "food"][i % 3] }); }
    for (let i = 0; i < 11; i++) insert(db, "comments", { post_id: 1 + ((i * 5) % 6), text: ["Nice!", "Thanks for this", "Where was it?"][i % 3] });
    return d.db;
  }
  if (d.fill === "none") return d.db;
  const now = Date.now();
  migrate(d, [FIRST], Date.parse("2026-11-02T10:12:00Z"));
  fill(d);
  if (k === "staging") { d.took = new Map([[FIRST.name, 214]]); step(d, ONE.map((t) => (t.name === "products" ? TWO.find((x) => x.name === "products")! : t)), {}); d.stopped = { name: SECOND.name, at: 2, of: SECOND.count, sql: SECOND_RUN[1].sql, error: "Lock wait timeout exceeded. Something else has the table open, as Server shows." }; return d.db; }
  if (k === "local") {
    const all = was(d), without = (days: number, second = false): Was => { const c: Db = { ...d, ran: new Map() }; put(c, all); c.db.run("DELETE FROM orders WHERE created_at > ?", [stamp(now - days * DAY)]); if (second) { migrate(c, [SECOND], now - 2 * DAY); c.db.run("UPDATE orders SET channel = 'phone' WHERE id % 5 = 0"); } return was(c); };
    d.saved = [{ name: "b3", at: now - 1.3 * DAY, why: "Once a day", auto: true, was: without(1.3, true) }, { name: "b2", at: now - 2.2 * DAY, why: "Before add-orders-channel", auto: true, was: without(2.2) }, { name: "b1", at: now - 9 * DAY, why: "By hand", auto: false, was: without(9) }];
  }
  migrate(d, [SECOND], now - 2 * DAY);
  d.db.run("UPDATE orders SET channel = 'phone' WHERE id % 5 = 0");
  d.db.run("UPDATE products SET updated_at = ?", [stamp(now - 2 * DAY)]);
  if (k === "local:shop_test") { keys(d.db, false); d.db.run("UPDATE orders SET user_id = 97 WHERE id = 3"); d.db.run("UPDATE order_items SET order_id = 88 WHERE id = 5"); keys(d.db, true); }
  return d.db;
}
const pendingIn = (id: string) => { const d = dbOf(id); return d.loose ? [] : folderOf(id).migrations.filter((m) => !d.ran.has(m.name)); };

let nth = 0;
const keep = (id: string, why: string, auto = true) => {
  const d = dbOf(id), o = optionsOf(d);
  if ((d.copy && auto) || (auto && o.before === "off" && /^Before (?!a restore|it was cleared)/.test(why))) return;
  (d.saved ??= []).unshift({ name: `s${++nth}`, at: Date.now(), why, auto, was: was(d) });
  let left = o.keep ?? 10;
  d.saved = d.saved.filter((b) => !b.auto || left-- > 0);
};
const keysOf = (t: Table) => t.fields.filter((f) => f.key).map((f) => q(f.name));
const keyList = (t: Table) => keysOf(t).join(", ");
const whereKey = (t: Table) => keysOf(t).map((k) => `${k} IS ?`).join(" AND ");
const rowsIn = (db: Sql, m: Model) => new Map(m.flatMap((t) => list(db, `SELECT ${keyList(t)}, * FROM ${q(t.name)}`).map((r) => { const n = keysOf(t).length; return [`${t.name} ${JSON.stringify(r.slice(0, n))}`, JSON.stringify(r.slice(n))] as [string, string]; })));
const cell = (v: any, f?: Field) => (v === null || v === undefined ? null : v instanceof Uint8Array ? { text: `0x${[...v.slice(0, 32)].map((b) => b.toString(16).padStart(2, "0")).join("")}`, size: v.length, binary: true } : f?.kind === "decimal" ? Number(v).toFixed(Number(f.size?.split(",")[1] ?? 2)) : String(v));
const plainOf = (m: Model, f: Field): string => { if (f.kind === "ref") { const k = keyField(m.find((t) => t.id === f.ref)); return k ? plainOf(m, k) : "number"; } return ["integer", "big", "decimal", "real"].includes(f.kind) ? "number" : f.kind === "choice" ? "option" : f.kind === "long" ? "text" : f.kind === "day" ? "date" : f.kind; };
const infoOf = (m: Model, f: Field) => {
  const to = m.find((x) => x.id === f.ref), k = to && keyField(to), type = typeText(m, f);
  return { name: f.name, type: type === "key" ? "int" : type, optional: f.optional, key: f.key, ref: to && k ? { table: to.name, field: k.name } : undefined, options: f.options, default: f.default === undefined ? undefined : defaultText(f), plain: plainOf(m, f) };
};
const typed = (m: Model, t: Table, name: string, text: string | null) => {
  if (text === null) return null;
  const f = t.fields.find((f) => f.name === name)!, plain = plainOf(m, f), size = f.kind === "text" ? Number(f.size ?? 255) : 0;
  if (size && text.length > size) wrong(`Data too long for column '${name}': it takes ${size} characters`);
  return (plain === "number" || plain === "boolean") && text.trim() !== "" && !Number.isNaN(Number(text)) ? Number(text) : text;
};
const table = (d: Db, name: string) => { const t = d.model.find((t) => t.name === name); if (!t) wrong(`Table '${d.database}.${name}' doesn't exist`); return t!; };
const fixed = (id: string) => (optionsOf(dbOf(id)).readOnly ? "Read only, by its Settings" : pendingIn(id).length ? "Read only: a migration is pending" : null);
const writable = (id: string) => { const db = open(id), no = fixed(id); if (no) wrong(`${no}.`); return db; };
const touch = (d: Db, t: Table, where: string, values: any[]) => { for (const f of t.fields) if (f.touch) d.db.run(`UPDATE ${q(t.name)} SET ${q(f.name)} = datetime('now') WHERE ${where}`, values); };

/** A plan as MySQL's EXPLAIN FORMAT = TREE writes it. */
const treeOf = (d: Db, sql: string, values: any) => planOf(d.db, sql, values).map((p: any) => {
  let m; const text: string = p.text, real = (n: string) => new RegExp(`\\b(\\w+)\\s+(?:AS\\s+)?${n}\\b`, "gi"), of = (n: string) => d.model.find((t) => t.name === n) ?? d.model.find((t) => [...sql.matchAll(real(n))].some((x) => x[1] === t.name)), count = (n: string) => { const t = of(n); return t ? one(d.db, `SELECT count(*) FROM ${q(t.name)}`) : 1; };
  const by = (s: string) => s.replace(/=\?/g, "").replace(/ AND /g, ", ");
  if ((m = /^SEARCH (\w+) USING INTEGER PRIMARY KEY \((.*)\)/.exec(text))) return { ...p, text: `-> Single-row index lookup on ${m[1]} using PRIMARY (${of(m[1])?.fields.find((f) => f.key)?.name ?? "id"})  (rows=1)` };
  if ((m = /^SEARCH (\w+) USING (?:COVERING )?INDEX sqlite_autoindex\w+ \((.*)\)/.exec(text))) return { ...p, text: `-> Single-row index lookup on ${m[1]} using PRIMARY (${by(m[2])})  (rows=1)` };
  if ((m = /^SEARCH (\w+) USING AUTOMATIC .*\((.*)\)/.exec(text))) return { ...p, about: `Reads every row of ${of(m[1])?.name ?? m[1]} once, and keeps it to look up ${by(m[2])}`, text: `-> Hash join over a table scan on ${m[1]}  (rows=${count(m[1])})` };
  if ((m = /^SEARCH (\w+) USING (?:COVERING )?INDEX (\w+) \((.*)\)/.exec(text))) return { ...p, text: `-> Index lookup on ${m[1]} using ${m[2]} (${by(m[3])})  (rows=${Math.max(1, Math.round(count(m[1]) / 6))})` };
  if ((m = /^SCAN (\w+) USING (?:COVERING )?INDEX (\w+)/.exec(text))) return { ...p, text: `-> Index scan on ${m[1]} using ${/^sqlite/.test(m[2]) ? "PRIMARY" : m[2]}  (rows=${count(m[1])})`, about: p.about.replace(/sqlite_autoindex\w+/, "PRIMARY") };
  if ((m = /^SCAN (\w+)/.exec(text))) return { ...p, text: `-> Table scan on ${m[1]}  (rows=${count(m[1])})` };
  if ((m = /^USE TEMP B-TREE FOR (.*)/.exec(text))) return { ...p, text: /ORDER/.test(m[1]) ? "-> Sort, with a filesort" : "-> Aggregate using a temporary table" };
  return { ...p, text: `-> ${text}` };
});
const ALTERS = /^\s*(ALTER|CREATE|DROP|RENAME|TRUNCATE)\b/i;
/** The few that only MySQL has. */
const ownAnswer = (d: Db, sql: string): { names: string[]; all: any[][] } | undefined => {
  const s = sql.trim(); let m;
  if (/^SHOW\s+TABLES$/i.test(s)) return { names: [`Tables_in_${d.database}`], all: [...d.model.map((t) => [t.name]), ...d.views.map((v) => [v.name])].sort() };
  if (/^SHOW\s+DATABASES$/i.test(s)) return { names: ["Database"], all: Object.keys(SERVERS[d.server].databases).map((n) => [n]) };
  if (/^SELECT\s+VERSION\(\)$/i.test(s)) return { names: ["VERSION()"], all: [[SERVERS[d.server].version.split(" ")[1]]] };
  if ((m = /^(?:DESCRIBE|DESC|SHOW\s+COLUMNS\s+FROM)\s+`?(\w+)`?$/i.exec(s))) return { names: ["Field", "Type", "Null", "Key", "Default", "Extra"], all: table(d, m[1]).fields.map((f) => [f.name, typeOf(d.model, f).toLowerCase(), f.optional ? "YES" : "NO", f.key ? "PRI" : f.index === "unique" ? "UNI" : f.index ? "MUL" : "", f.default ?? null, [f.auto && "auto_increment", f.touch && "on update CURRENT_TIMESTAMP"].filter(Boolean).join(" ")]) };
  if ((m = /^SHOW\s+CREATE\s+TABLE\s+`?(\w+)`?$/i.exec(s))) { const t = table(d, m[1]); return { names: ["Table", "Create Table"], all: [[t.name, createText(d.model, t)]] }; }
};
const createText = (m: Model, t: Table) => schemaSql(m, []).split("\n\n").find((s) => s.startsWith(`CREATE TABLE ${q(t.name)} `))!.trim();

/** What the setup starts from. */
const guess = (d: Db): MySetup => {
  const server = SERVERS[d.server], of = folders[d.folder], o = optionsOf(d), again = !d.unset, runs = of.migrations.length;
  const databases = Object.entries(server.databases).map(([name, m]) => ({ name, tables: m === "empty" ? 0 : m.length })), first = databases.find((x) => x.name === d.database) ?? databases[0], env = again ? o.env : envOf(server), off = env === "production" ? "off" as const : "" as const;
  return { server: server.name, host: server.host, version: server.version, again, name: o.name, env, database: first?.name ?? "", create: !first, way: again ? (d.loose ? "direct" : "migrations") : runs || !first?.tables ? "migrations" : "adopt", migrations: of.paths.migrations, app: of.paths.app, use: again ? of.main !== "" && DATABASES[of.main] === d : env === "local",
    readOnly: again ? o.readOnly : env === "production", confirm: again ? o.confirm as "" : "", before: again ? o.before as "" : off, daily: again ? o.daily as "" : off, databases, migrationsIn: runs, found: { migrations: runs ? [of.paths.migrations] : [], app: runs ? [of.paths.app] : [] } };
};
const envOf = (server: Server): Env => (/local|127\./.test(server.host) ? "local" : /stag|test/.test(server.host) ? "staging" : "production");
/** Opens a database of its server as it is, until its setup is done. */
const pointTo = (d: Db, name: string) => { const model = SERVERS[d.server].databases[name] ?? "empty"; Object.assign(d, { database: name, fill: fillOf(model), db: undefined, model: [], views: [], ran: new Map(), took: undefined, stopped: undefined, back: undefined, saved: undefined, loose: true, places: {} }); };
const newDb = (server: string, wanted = ""): Db => {
  const s = SERVERS[server], names = Object.keys(s.databases), env = envOf(s), d = entry({ server, database: "", folder: project, at, unset: true, options: { env, readOnly: env === "production", askName: env === "production" } });
  pointTo(d, names.includes(wanted) ? wanted : names.find((n) => n === "shop") ?? names.find((n) => s.databases[n] !== "empty") ?? names[0]);
  return d;
};
/** A connection from the form. The mock has a server for any address. */
export const connected = (c: any) => {
  const known = SERVERS[c.id];
  const ssh = c.ssh, server: Server = { ...(known ?? { up: 86400, version: "MySQL 8.4.3", from: "", running: [], databases: { blog: BLOG, new_shop: "empty" } }), name: c.name, host: c.host, port: c.port, user: c.user, keep: c.keep, ssh, tls: { off: "not encrypted", on: "encrypted", verify: "encrypted, and its certificate is checked" }[c.tls as "on"] };
  SERVERS[c.id] = server;
  if (!known) DATABASES[c.id] = newDb(c.id, c.database);
};
export const connections = () => Object.entries(SERVERS).filter(([k]) => Object.values(DATABASES).some((d) => d.server === k && !d.hidden && d.at === at)).map(([id, s]) => ({ id, name: s.name, kind: "mysql", host: s.host, port: s.port, user: s.user, database: DATABASES[id]?.database ?? "", tls: /not/.test(s.tls) ? "off" : /checked/.test(s.tls) ? "verify" : "on", ca: "", ssh: s.ssh, keep: s.keep }));

const calls_: Record<string, (a: any) => unknown> = {
  find: () => Object.values(DATABASES).some((d) => d.at === at && !d.hidden) ? [] : [{ id: "compose", name: "db in compose.yml", from: "compose.yml", detail: "MySQL 8.4 on port 3306, not running", act: "Start and Set Up", connection: { host: "localhost", port: 3306, user: "dev", database: "shop" }, off: true }],
  choose: async () => {
    await new Promise((r) => setTimeout(r, 900));
    const k = `${at}-db`;
    SERVERS[k] = { ...SERVERS.local, running: [], up: 4, databases: at === "setup" ? { shop: "empty" } : { blog: BLOG, playground: "empty" } };
    DATABASES[k] = newDb(k);
    return { id: `my-${k}` };
  },
  setup: async ({ id, setup: s }) => {
    await new Promise((r) => setTimeout(r, 400));
    const d = dbOf(id), server = SERVERS[d.server], f = folders[project];
    if (s.create && s.database in server.databases) wrong(`There is a database ${s.database} already.`);
    if (s.way !== "direct") for (const p of [s.migrations, s.app]) if (!/^[\w@-][\w.@-]*(\/[\w@-][\w.@-]*)*$/.test(p)) wrong(`${p} is not a path inside the project.`);
    if (s.way !== "direct" && !/\.[jt]s$/.test(s.app)) wrong("Opened by has to be a .ts or .js file.");
    if (s.create) server.databases[s.database] = "empty";
    if (d.unset || s.database !== d.database) pointTo(d, s.database);
    d.unset = undefined;
    d.options = { ...d.options, name: s.name.trim(), env: s.env, readOnly: s.readOnly, askName: s.env === "production", confirm: s.confirm, before: s.before, daily: s.daily };
    const was = d.loose; d.loose = s.way === "direct"; if (d.loose && !was) d.places = {}; if (!d.loose) d.places = undefined;
    if (!d.loose) { f.paths = { migrations: s.migrations, app: s.app }; f.set = true; if (s.use) f.main = key(id); }
    if (d.fill === "big" && !Object.keys(f.places).length) f.places = { ...PLACES };
    if (s.way === "adopt") { d.loose = true; d.places = {}; adopt(id); }
    save();
  },
  open: async ({ id, password, keep }) => {
    await new Promise((r) => setTimeout(r, 500));
    const d = dbOf(id), s = SERVERS[d.server];
    if (!password) wrong(`Access denied for user '${s.user}'. In the mock, any password works.`);
    s.keep = keep; d.needs = undefined;
  },
  databases: () => Object.entries(DATABASES).filter(([, d]) => !d.hidden && d.at === at).map(([k, d]) => {
    const s = SERVERS[d.server], name = d.copy ? `Copy of ${d.copy}` : optionsOf(d).name || s.name;
    return { id: `my-${k}`, name, detail: d.unset ? "not set up yet" : d.copy ? "copy" : d.needs ? "asks for its password" : d.database, copy: !!d.copy, main: !d.copy && !d.loose && folders[d.folder].main === k, env: d.unset ? "local" : optionsOf(d).env, closed: !!d.needs, ready: !d.unset };
  }),
  other: ({ id, name, create }) => {
    const d = dbOf(id), s = SERVERS[d.server];
    if (create) { if (!/^\w+$/.test(name)) wrong("A name has letters, numbers and _."); if (name in s.databases) wrong(`There is a database ${name} already.`); s.databases[name] = "empty"; }
    const found = Object.entries(DATABASES).find(([, o]) => o.server === d.server && o.database === name && !o.copy);
    if (found) { found[1].hidden = false; return `my-${found[0]}`; }
    const k = `${d.server}:${name}`;
    DATABASES[k] = entry({ server: d.server, database: name, folder: d.folder, at: d.at, options: { ...d.options, name: `${s.name}, ${name}` } });
    return `my-${k}`;
  },
  server: ({ id }) => {
    const d = dbOf(id), s = SERVERS[d.server], db = open(id), up = s.up + Math.round((Date.now() - begin) / 1000);
    return { version: s.version, up, connections: s.running.length + 4, most: 151, running: s.running.map((r) => ({ id: r.id, user: r.user, from: r.from, what: r.what, state: r.state, mine: false, seconds: Math.round((Date.now() - r.since) / 1000) })),
      tables: d.model.map((t) => { const n = one(db, `SELECT count(*) FROM ${q(t.name)}`) as number, page = 16384; return { name: t.name, rows: n, data: page * Math.max(1, Math.ceil((n * t.fields.length * 24) / page)), index: page * t.fields.filter((f) => f.index).reduce((sum) => sum + Math.max(1, Math.ceil((n * 20) / page)), 0) }; }) };
  },
  stop: ({ id, query }) => { const s = SERVERS[dbOf(id).server]; s.running = s.running.filter((r) => r.id !== query); if (query === 8841) s.running = []; },
  project: ({ id }) => {
    const d = dbOf(id), f = folderOf(id), s = SERVERS[d.server], server = { host: s.host, port: s.port, user: s.user, tls: s.tls, ssh: s.ssh, name: s.name, version: s.version, keep: s.keep, from: s.from };
    const own = folders[project].migrations.length > 0, common = { server, database: d.database, options: optionsOf(d), paths: f.paths, own, loose: !!d.loose, others: Object.keys(s.databases).filter((n) => n !== d.database) };
    if (d.needs) return { ...common, locked: true, model: [], views: [], migrations: [], elsewhere: [], undo: false, main: false, ahead: false, size: 0 };
    const db = open(id), pending = pendingIn(id), last = pending.at(-1), places = d.loose ? d.places! : f.places;
    let model = last?.model ?? d.model;
    if (model.length && !model.some((t) => places[t.name])) model = arrange(model);
    let y = Math.max(0, ...model.map((t) => (places[t.name] ? places[t.name][1] + box.height(t) : 0)));
    model = model.map((t) => { const p = places[t.name]; if (p) return { ...t, x: p[0], y: p[1] }; if (!Object.keys(places).length || !model.some((o) => places[o.name])) return t; const at = { ...t, x: 0, y: y + 40 }; y = at.y + box.height(t); return at; });
    return { ...common, model, views: last?.views ?? d.views, migrations: d.loose ? [] : f.migrations.map((m) => ({ name: m.name, file: `${f.paths.migrations}/${m.name}.sql`, at: d.ran.get(m.name) ?? null, took: d.ran.has(m.name) ? d.took?.get(m.name) ?? 12 + (m.text.length % 90) : null })), elsewhere: d.loose ? [] : d.gone ?? [],
      undo: !!d.back, main: !d.copy && !d.loose && f.main === key(id), copy: d.copy, ahead: !!d.copy && !d.loose && f.migrations.length > d.from!, stopped: d.stopped, size: one(db, "PRAGMA page_size") * one(db, "PRAGMA page_count") };
  },
  tables: ({ id }) => {
    const d = dbOf(id);
    if (d.needs) return [];
    const db = open(id), m = d.model;
    return [...m.map((t) => ({ name: t.name, view: false, count: one(db, `SELECT count(*) FROM ${q(t.name)}`), fields: t.fields.map((f) => infoOf(m, f)),
      incoming: m.flatMap((o) => o.fields.filter((f) => f.ref === t.id && keyField(t)).map((f) => ({ table: o.name, field: f.name, column: keyField(t)!.name, onDelete: f.onDelete }))) })),
    ...d.views.map((v) => { const first = rows(db, `SELECT * FROM ${q(v.name)} LIMIT 1`)[0] ?? {}; return { name: v.name, view: true, count: one(db, `SELECT count(*) FROM ${q(v.name)}`), incoming: [], fields: rows(db, `PRAGMA table_info(${q(v.name)})`).map((c) => ({ name: c.name, type: typeof first[c.name] === "number" ? "number" : "text", optional: true, key: false, plain: typeof first[c.name] === "number" ? "number" : "text" })) }; })];
  },
  rows: ({ id, page: { table: name, where, order, offset } }) => {
    const db = open(id), d = dbOf(id), view = d.views.some((v) => v.name === name), t = view ? undefined : table(d, name), start = performance.now();
    if (statements(where).length > 1) wrong("A condition cannot have a semicolon.");
    const own = t ? keysOf(t) : [], by = order || (t && t.fields.some((f) => f.key && f.auto) ? `${own[0]} DESC` : "");
    const sql = `SELECT *\nFROM ${q(name)}${where.trim() ? `\nWHERE ${where.trim()}` : ""}${by ? `\nORDER BY ${by}` : ""}`, lite = tr(sql);
    const all: any[] = []; let names: string[] = [];
    try { const s = db.prepare(lite.replace("SELECT *", `SELECT ${[...own, "*"].join(", ")}`) + ` LIMIT 101 OFFSET ${offset}`); names = s.getColumnNames().slice(own.length); try { while (s.step()) all.push(s.get()); } finally { s.free(); } } catch (e) { wrong(saidAs(e, d)); }
    const plan = where.trim() ? planOf(db, lite, undefined)[0]?.text ?? "" : "", m = /^SEARCH \w+ USING (?:COVERING )?INDEX (\w+)/.exec(plan);
    return { rows: all.slice(0, 100).map((r) => ({ key: t ? JSON.stringify(r.slice(0, own.length)) : JSON.stringify([offset + all.indexOf(r)]), values: Object.fromEntries(names.map((n, i) => [n, cell(r[own.length + i], t?.fields.find((f) => f.name === n) ?? (n === "spent" ? { kind: "decimal", size: "10,2" } as Field : undefined))])) })), more: all.length > 100, took: Math.max(1, Math.round(performance.now() - start)),
      how: !plan ? "" : /PRIMARY KEY/.test(plan) || (m && /^sqlite_autoindex/.test(m[1])) ? "by key" : m ? `index ${m[1]}` : /^SCAN/.test(plan) ? "reads every row" : "", fixed: view ? "A view only reads other tables" : fixed(id), sql: `${sql}\nLIMIT 100;` };
  },
  save: ({ id, table: name, changes }) => {
    const db = writable(id), d = dbOf(id), t = table(d, name);
    together(db, () => { for (const { key: k, cells } of changes) {
      const own = JSON.parse(k);
      for (const { column, value, before } of cells) {
        try { db.run(`UPDATE ${q(name)} SET ${q(column)} = ? WHERE ${whereKey(t)} AND ${q(column)} IS ?`, [typed(d.model, t, column, value), ...own, typed(d.model, t, column, before && typeof before === "object" ? before.text : before)]); } catch (e) { if ((e as any).kind) throw e; wrong(saidAs(e, d)); }
        if (!db.getRowsModified()) wrong(`Someone else changed ${column} of ${name} ${own.join(" / ")}. Discard this change to see its value.`);
      }
      if (!cells.some((c: any) => t.fields.find((f) => f.name === c.column)?.touch)) touch(d, t, whereKey(t), own);
    } });
  },
  insert: ({ id, table: name, cells }) => {
    const db = writable(id), d = dbOf(id), t = table(d, name), missing = t.fields.find((f) => !f.optional && f.default === undefined && !f.auto && cells[f.name] === undefined);
    if (missing) wrong(`Field '${missing.name}' doesn't have a default value`);
    try { const n = insert(db, name, Object.fromEntries(Object.entries(cells).map(([c, v]) => [c, typed(d.model, t, c, v as string)]))); return JSON.stringify(list(db, `SELECT ${keyList(t)} FROM ${q(name)} WHERE rowid = ${n}`)[0]); } catch (e) { if ((e as any).kind) throw e; return wrong(saidAs(e, d)); }
  },
  refs: ({ id, table: name, key: k }) => {
    const db = open(id), d = dbOf(id), t = table(d, name);
    if (!keyField(t)) return [];
    const [v] = JSON.parse(k);
    return d.model.flatMap((o) => o.fields.filter((f) => f.ref === t.id).map((f) => ({ table: o.name, field: f.name, count: one(db, `SELECT count(*) FROM ${q(o.name)} WHERE ${q(f.name)} = ?`, [v]), where: `${q(f.name)} = ${typeof v === "number" ? v : lit(v)}` })));
  },
  try_delete: ({ id, table: name, key: k }) => {
    const db = writable(id), d = dbOf(id), m = d.model, t = table(d, name), count = () => m.map((o) => one(db, `SELECT count(*) FROM ${q(o.name)}`) as number);
    const loose = m.flatMap((o) => o.fields.filter((f) => f.onDelete === "SET NULL").map((f) => ({ table: o.name, sql: `SELECT count(*) FROM ${q(o.name)} WHERE ${q(f.name)} IS NULL` }))), empty = () => loose.map((l) => one(db, l.sql) as number);
    const a = count(), b = empty();
    db.run("SAVEPOINT try");
    try {
      db.run(`DELETE FROM ${q(name)} WHERE ${whereKey(t)}`, JSON.parse(k));
      const c = count(), e = empty();
      return { stopped: "", gone: m.map((o, i) => ({ table: o.name, count: a[i] - c[i] - (o.name === name ? 1 : 0) })).filter((x) => x.count > 0), emptied: loose.map((l, i) => ({ table: l.table, count: e[i] - b[i] })).filter((x) => x.count > 0) };
    } catch (e) {
      if (!/FOREIGN KEY/.test(String(e))) throw e;
      const own = keyField(t), by = own ? m.flatMap((o) => o.fields.filter((f) => f.ref === t.id && (f.onDelete === "" || f.onDelete === "RESTRICT")).map((f) => ({ name: `${o.name}.${f.name}`, n: one(db, `SELECT count(*) FROM ${q(o.name)} WHERE ${q(f.name)} = ?`, JSON.parse(k)) as number }))).filter((x) => x.n) : [];
      return { gone: [], emptied: [], stopped: by.length ? `It cannot be deleted while ${by.map((x) => `${x.n} ${x.n === 1 ? "row needs" : "rows need"} it, by ${x.name}`).join(", and ")}. The relation says so, and you can change it in the diagram.` : "It cannot be deleted, because a row that would go with it is needed by another." };
    } finally { db.run("ROLLBACK TO try"); db.run("RELEASE try"); }
  },
  delete: ({ id, table: name, key: k }) => { const db = writable(id); db.run(`DELETE FROM ${q(name)} WHERE ${whereKey(table(dbOf(id), name))}`, JSON.parse(k)); },
  names: ({ id, table: name }) => {
    const db = open(id), t = dbOf(id).model.find((t) => t.name === name), k = keyField(t), label = t?.fields.find((f) => /^(name|title|email)$/.test(f.name));
    return k ? rows(db, `SELECT ${q(k.name)} AS id, ${label ? q(label.name) : "''"} AS name FROM ${q(name)} ORDER BY 1 ${k.auto ? "DESC" : ""} LIMIT 100`).map((r: any) => ({ id: String(r.id), name: String(r.name) })) : [];
  },
  run: ({ id, text, values, write }) => {
    const db = open(id), d = dbOf(id), all = statements(text).map((s) => text.slice(s.from, s.to).replace(/;\s*$/, "").replace(/^(\s*--.*\n)+/, "")), call = all.map(writes).find(Boolean), start = performance.now();
    if (!all.length) wrong("There is no statement to run.");
    if (all.some((s) => /\bRETURNING\b/i.test(outside(s, (x) => x)))) wrong("You have an error in your SQL syntax, near 'RETURNING'. MySQL does not have it.");
    if (call && fixed(id)) wrong(`${fixed(id)}.`);
    if (all.some((s) => ALTERS.test(s))) wrong("The mock changes tables only in the diagram.");
    if (call && !write) throw { kind: "writes", call, every: all.some((s) => /^(UPDATE|DELETE)$/.test(writes(s) ?? "") && !/\bWHERE\b/i.test(s)) };
    const used: Record<string, "read" | "changed"> = {};
    let answer: { names: string[]; all: any[][] } | undefined, changed = 0, plan: any[] = [], last: number | undefined;
    const bind = (sql: string) => { const names = [...new Set(sql.replace(/'(?:[^']|'')*'/g, "''").match(/(?<!\w):[a-z_]\w*/gi) ?? [])]; return names.length ? Object.fromEntries(names.map((n) => { const v = values[n] ?? ""; return [n, v === "" ? null : Number.isNaN(Number(v)) ? v : Number(v)]; })) : undefined; };
    together(db, () => { for (const raw of all) {
      const own = ownAnswer(d, raw);
      if (own) { answer = own; plan = []; continue; }
      const sql = tr(raw.replace(/^\s*EXPLAIN\s+/i, "")), v = bind(sql), kind = writes(raw);
      try {
        plan = treeOf(d, sql, v);
        if (/^\s*EXPLAIN\b/i.test(raw)) { answer = { names: ["EXPLAIN"], all: plan.map((p) => [`${"    ".repeat(p.depth)}${p.text}`]) }; continue; }
        for (const [n, how] of Object.entries(usedBy(db, sql, v) as Record<string, "read" | "changed">)) if (used[n] !== "changed") used[n] = how;
        const s = db.prepare(sql);
        try { if (v) s.bind(v); const names = s.getColumnNames(), found: any[][] = []; while (s.step()) found.push(s.get()); if (names.length) answer = { names, all: found }; else if (kind) answer = undefined; if (kind) { changed += db.getRowsModified(); if (kind === "INSERT" && d.model.some((t) => t.fields.some((f) => f.auto) && new RegExp(`INTO\\s+\`?${t.name}\\b`, "i").test(sql))) last = one(db, "SELECT last_insert_rowid()"); } } finally { s.free(); }
        if (kind === "UPDATE") for (const t of d.model) if (used[t.name] === "changed") { const where = /\bWHERE\b([\s\S]*)$/i.exec(sql)?.[1] ?? "1"; if (!v) try { touch(d, t, where, []); } catch { /* Its rows are not found that way any more. */ } }
      } catch (e) { if ((e as any).kind) throw e; wrong(saidAs(e, d, raw)); }
    } });
    const { names = [], all: found = [] } = answer ?? {}, numbers = names.map((_, i) => found.some((r) => r[i] !== null) && found.every((r) => r[i] === null || typeof r[i] === "number")), exact = names.map((n, i) => numbers[i] && (/^(sum\()?\w*(total|spent|price|amount)\)?$/i.test(n) || found.some((r) => r[i] !== null && !Number.isInteger(r[i]))) && found.every((r) => Math.abs((r[i] ?? 0) * 100 - Math.round((r[i] ?? 0) * 100)) < 1e-6));
    const shown = (v: any, i: number) => (exact[i] && typeof v === "number" ? v.toFixed(2) : v);
    return { rows: answer ? { columns: names.map((name, i) => ({ name, number: numbers[i], editable: false })), rows: found.slice(0, 1000).map((r) => r.map((v, i) => cell(shown(v, i)))), keys: [], more: found.length > 1000, affected: null, took: 1, fixed: null } : null,
      json: JSON.stringify(found.map((r) => Object.fromEntries(names.map((n, i) => [n, r[i] instanceof Uint8Array ? cell(r[i]) : shown(r[i], i)]))), null, 2), changed, last, took: Math.max(1, Math.round(performance.now() - start)), plan, used };
  },
  place: ({ id, places }) => { const d = dbOf(id); if (d.loose) d.places = { ...d.places, ...places }; else folderOf(id).places = { ...folderOf(id).places, ...places }; save(); },
  check: ({ id, model }) => {
    const db = open(id), out: Record<string, any> = {};
    for (const s of diff(dbOf(id).model, model)) {
      const a = (out[s.id] = { rows: 0, bad: 0, cut: 0, values: [] as string[] });
      if (!s.rowsOf) continue;
      const count = (where: string) => one(db, `SELECT count(*) FROM ${q(s.rowsOf!)} WHERE ${tr(where)}`) as number;
      a.rows = count("1");
      if (s.cut) a.cut = count(s.cut);
      if (!s.bad) continue;
      // It may refer to a table that is new too.
      try { a.bad = count(s.bad); } catch { a.bad = a.rows; continue; }
      if (s.value) a.values = list(db, `SELECT DISTINCT ${s.value} FROM ${q(s.rowsOf)} WHERE (${tr(s.bad)}) AND ${s.value} IS NOT NULL LIMIT 3`).map((r: any[]) => String(r[0]));
    }
    return out;
  },
  apply: async ({ id, name, code, model, answers, places }) => {
    await new Promise((r) => setTimeout(r, 300));
    writable(id);
    const d = dbOf(id), f = folderOf(id), before = { ...was(d), migrations: f.migrations }, start = performance.now();
    (window as any).ran = code;
    try { step(d, model, answers); } catch (e) { put(d, before); wrong(saidAs(e, d)); }
    const after = was(d);
    put(d, before); keep(id, `Before ${name.replace(/^[\d-]+--\d+--/, "")}`); put(d, after);
    if (d.loose) d.places = places; else { f.places = places; f.migrations = [...f.migrations, { name, text: code, count: code.split(/;\n/).length - 1, model: d.model, views: d.views, answers }]; d.ran.set(name, Date.now()); }
    d.back = optionsOf(d).before === "off" ? undefined : before;
    save();
    return { took: Math.max(1, Math.round(performance.now() - start)) };
  },
  undo: ({ id }) => { const d = dbOf(id); if (!d.back) return; put(d, d.back); if (!d.loose) folderOf(id).migrations = d.back.migrations; d.back = undefined; save(); },
  migrate: async ({ id, upTo }) => {
    await new Promise((r) => setTimeout(r, 500)); open(id);
    const d = dbOf(id), start = performance.now(), backup = !d.copy && optionsOf(d).before !== "off", all = folderOf(id).migrations.filter((m) => !upTo || m.name <= upTo);
    if (!d.stopped) keep(id, "Before a migration");
    try { migrate(d, all); } catch (e) { wrong(saidAs(e, d)); }
    if (!d.stopped || all.some((m) => m.name === d.stopped.name)) d.stopped = undefined;
    if (!d.copy) SERVERS[d.server].databases[d.database] = d.model;
    return { took: Math.max(1, Math.round(performance.now() - start)), backup };
  },
  guess: ({ id }) => guess(dbOf(id)),
  refresh: () => {}, end: () => {}, version: ({ id }) => String(dbOf(id).changes ?? 0), stamp: () => folders[project].migrations.map((m) => m.name).join() + JSON.stringify(folders[project].paths),
  file: async ({ id, restore }) => { await new Promise((r) => setTimeout(r, 400)); open(id); if (!restore) return; wrong("The mock has no files outside of the project to load."); },
  adopt: ({ id }) => { adopt(id); save(); },
  default: ({ id }) => { folderOf(id).main = key(id); save(); },
  forget: ({ id }) => { const d = dbOf(id); d.hidden = true; if (folderOf(id).main === key(id)) folderOf(id).main = ""; if (d.unset) delete DATABASES[key(id)]; save(); },
  copy: async ({ id, backup }) => {
    await new Promise((r) => setTimeout(r, 300));
    open(id);
    const d = dbOf(id), b = d.saved?.find((b) => b.name === backup)?.was ?? was(d), f = folderOf(id), k = `copy${++nth}`, ran = new Set(b.ran.map(([n]) => n)), all = backup ? f.migrations.filter((m) => ran.has(m.name)) : f.migrations;
    folders[k] = { ...f, migrations: all, places: { ...f.places } };
    const c = (DATABASES[k] = entry({ folder: k, at: d.at, server: "local", database: `${d.database}_copy`, copy: optionsOf(d).name || SERVERS[d.server].name, of: key(id), loose: d.loose, places: d.places && { ...d.places }, from: backup ? Infinity : all.length, options: { env: "local" } }));
    put(c, b);
    return `my-${k}`;
  },
  keep: ({ id }) => { const d = dbOf(id), of = DATABASES[d.of!], f = folderOf(id), to = folders[of.folder]; to.migrations = f.migrations; to.places = { ...f.places }; d.from = f.migrations.length; save(); return `my-${d.of}`; },
  backups: ({ id }) => {
    const d = dbOf(id), now = rowsIn(open(id), d.model);
    return (d.saved ?? []).map((b) => { const then = rowsIn(fresh(b.was.bytes), b.was.model); return { name: b.name, at: b.at, why: b.why, size: Math.round([...then].join().length / 3.4) + 1400, rows: then.size, since: [...new Set([...now.keys(), ...then.keys()])].filter((k) => now.get(k) !== then.get(k)).length }; });
  },
  snapshot: async ({ id }) => { await new Promise((r) => setTimeout(r, 200)); open(id); keep(id, "By hand", false); },
  return: ({ id, name }) => { const d = dbOf(id), b = d.saved!.find((b) => b.name === name)!; keep(id, "Before a restore"); put(d, b.was); d.back = undefined; },
  drop: ({ id, name }) => { const d = dbOf(id); d.saved = d.saved!.filter((b) => b.name !== name); },
  test: async ({ id }) => {
    await new Promise((r) => setTimeout(r, 300));
    const db = open(id), d = dbOf(id), m = d.model, s = SERVERS[d.server], start = performance.now(), pending = pendingIn(id), n = m.reduce((sum, t) => sum + (one(db, `SELECT count(*) FROM ${q(t.name)}`) as number), 0);
    const rowOf = (t: Table, r: any[], text: string) => { const ks = keysOf(t); return { table: t.name, where: ks.map((k, i) => `${k} = ${typeof r[i] === "number" ? r[i] : lit(String(r[i]))}`).join(" AND "), text: `${t.name} ${r.slice(0, ks.length).join(" / ")} ${text}` }; };
    const lost = links(m).flatMap(({ from: t, field: f, to }) => list(db, `SELECT ${keyList(t)}, ${q(f.name)} FROM ${q(t.name)} WHERE ${q(f.name)} IS NOT NULL AND ${q(f.name)} NOT IN (SELECT ${q(keyField(to)!.name)} FROM ${q(to.name)}) LIMIT 5`).map((r: any[]) => rowOf(t, r, `refers to ${to.name} ${r.at(-1)}, which is gone.`)));
    const bad = m.flatMap((t) => t.fields.filter((f) => f.check).flatMap((f) => list(db, `SELECT ${keyList(t)}, ${q(f.name)} FROM ${q(t.name)} WHERE NOT (${tr(f.check!)}) LIMIT 5`).map((r: any[]) => rowOf(t, r, `has ${f.name} "${r.at(-1)}", which has to be ${f.check}.`))));
    const check = (name: string, bad: any[], good: string) => ({ name, state: bad.length ? "bad" : "good", text: bad.length ? `${bad.length} ${bad.length === 1 ? "row does" : "rows do"} not fit.` : good, rows: bad.slice(0, 5) });
    const full = m.flatMap((t) => t.fields.filter((f) => f.auto && f.kind === "integer").map((f) => ({ t, n: (one(db, `SELECT max(${q(f.name)}) FROM ${q(t.name)}`) ?? 0) as number }))).sort((a, b) => b.n - a.n)[0];
    return [
      { name: "Server", state: "good", text: `${s.version} answers in ${s.host === "localhost" ? 1 : 38} ms, and Brisa ${optionsOf(d).readOnly ? "only reads" : `may ${/readonly/.test(s.user) ? "only read" : "change tables and rows"}`} as ${s.user}.`, rows: [] },
      { name: "Tables", state: "good", text: `Nothing is broken in them. ${n} rows, read in ${Math.max(1, Math.round(performance.now() - start))} ms.`, rows: [] },
      d.loose ? { name: "Migrations", state: "off", text: "This database has none.", rows: [] } : { name: "Migrations", state: pending.length ? "bad" : "good", text: d.stopped ? "One stopped halfway. Go on with it in Tables." : pending.length ? "The project has newer ones. Run them in Tables." : `All ${folderOf(id).migrations.length} ran, and the tables are as they leave them.`, rows: [] },
      check("Rows fit their tables", bad, "Every value is one that its column takes."),
      check("Relations", lost, links(m).length ? "Every reference leads to a row." : "There are none."),
      { name: "Text", state: "good", text: "Every table and the connection use utf8mb4, so any language and emoji fit.", rows: [] },
      { name: "Room", state: "good", text: full ? `The key of ${full.t.name} got to ${full.n} of 2,147,483,647.` : "No table counts its rows.", rows: [] },
    ];
  },
  fill: ({ id, tables, count }) => {
    const db = writable(id), d = dbOf(id), m = d.model, word = () => pick(["amber", "birch", "cobalt", "dune", "ember", "fjord", "grove", "harbor"]), names = ["Ivy Chen", "Jonas Berg", "Kira Novak", "Leo Costa", "Maya Haddad", "Nils Vogt", "Olga Petrov", "Paul Mensah"];
    let total = 0;
    together(db, () => { for (const t of inOrder(m).filter((t) => tables.includes(t.name))) {
      const ids: Record<string, any[]> = {};
      for (const f of t.fields) if (f.ref) { const to = m.find((x) => x.id === f.ref)!; ids[f.name] = list(db, `SELECT ${q(keyField(to)!.name)} FROM ${q(to.name)}`).map((r: any[]) => r[0]); }
      for (let n = 0, tries = 0; n < count && tries < count * 6; tries++) {
        const who = pick(names), tail = Math.floor(random() * 1e6).toString(36), row: any = {};
        for (const f of t.fields) {
          if (f.auto || (f.optional && random() < 0.4) || (f.default && f.kind === "date")) continue;
          row[f.name] = f.ref ? pick(ids[f.name]) : f.kind === "choice" ? pick(f.options!) : f.kind === "boolean" ? Number(random() < 0.6) : f.kind === "date" ? stamp(Date.now() - random() * 30 * DAY) : f.kind === "day" ? stamp(Date.now() - random() * 30 * DAY).slice(0, 10) : ["integer", "big"].includes(f.kind) ? Math.ceil(random() * 20) : ["real", "decimal"].includes(f.kind) ? Math.ceil(random() * 900) / 10 : f.kind === "json" ? JSON.stringify([word()]) : (/email/.test(f.name) ? `${who.split(" ")[0].toLowerCase()}-${tail}@mail.example` : f.key || f.index === "unique" ? `${word()}-${tail}` : f.name === "name" && /user|author|people|customer/.test(t.name) ? who : `${word()} ${word()}`).slice(0, Number(f.size ?? 255));
        }
        try { insert(db, t.name, row); n++; total++; } catch (e) { if (tries === count * 6 - 1 && !n) throw e; }
      }
    } });
    return total;
  },
  set: ({ id, options: { keepIn, ...options } }) => { const d = dbOf(id); if (keepIn) SERVERS[d.server].keep = keepIn; d.options = { ...d.options, ...options }; },
  there: ({ path }) => disk.has(path),
  paths: ({ id, paths }) => {
    for (const p of Object.values(paths) as string[]) if (!/^[\w@-][\w.@-]*(\/[\w@-][\w.@-]*)*$/.test(p)) wrong(`${p} is not a path inside the project.`);
    if (paths.app && !/\.[jt]s$/.test(paths.app)) wrong("This has to be a .ts or .js file.");
    folderOf(id).paths = { ...folderOf(id).paths, ...paths }; save();
  },
  clear: ({ id }) => { const d = dbOf(id); open(id); if (optionsOf(d).readOnly) wrong("Read only, by its Settings."); keep(id, "Before it was cleared"); d.db = fresh(); d.fill = "none"; d.model = []; d.views = []; d.ran = new Map(); d.took = undefined; d.stopped = undefined; d.back = undefined; },
  drop_database: ({ id }) => { const d = dbOf(id); if (optionsOf(d).readOnly) wrong("Read only, by its Settings."); delete SERVERS[d.server].databases[d.database]; delete DATABASES[key(id)]; },
};
function adopt(id: string) {
  const d = dbOf(id); open(id);
  const f = folders[project], m = arrange(d.model), first: Migration = { name: "2026-12-23--001--first", text: schemaSql(d.model, d.views), count: d.model.length, model: d.model, views: d.views, answers: {} };
  folders[project] = { ...f, migrations: [first], places: { ...Object.fromEntries(m.map((t) => [t.name, [t.x, t.y]])), ...d.places } as Folder["places"] };
  d.ran.set(first.name, Date.now()); d.loose = false; d.folder = project;
}
export const calls: Record<string, (a: any) => unknown> = Object.fromEntries(Object.entries(calls_).map(([name, f]) => [`mysql_${name}`, async (a: any) => {
  await ready;
  try { return structuredClone(await f(a)); } catch (e) { if ((e as any)?.kind) throw e; return wrong(e); }
}]));
export const start = () => ready.then(save);
