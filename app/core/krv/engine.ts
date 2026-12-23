/**
 * Worker: one open database, with the project's own tables and its own deno-krv. The project's code runs only in workers
 * like this one: a new one starts when that code changes, as modules are loaded once.
 *
 * It opens nothing with `openKRV`, which would run migrations and rebuild indexes: looking at a database must not change
 * it. `openKRV` gets an empty database in memory instead, and what it returns is then pointed at the real one.
 */
import * as krv from "brisa:deno-krv";
import { hooks } from "./shim.ts";
import { type Any, type Config, infer, modelOf, type Places, type Shape, shapesOf } from "./shape.ts";
import { type Model, type Step, tableById, tablesOf } from "./model.ts";
import { fill } from "./fill.ts";
import { check } from "./check.ts";
import { Failure, failureOf, wrong } from "./failure.ts";

export type Secrets = { key?: string; pepper?: string; token?: string };
export type Start = {
  /** A file, or the address of a remote one. */
  path: string;
  /** The file with the tables; without one they are worked out from the rows. */
  tables?: string;
  /** That file gives the tables itself, and has no `defineKRV` that runs. */
  made?: boolean;
  migrations: { name: string; url: string }[];
  secrets: Secrets;
  /** Why nothing here may change it. */
  fixed: string;
  copy: boolean;
};
type Key = (string | number)[];
type Row = Record<string, Any>;

const openKv = Deno.openKv;
const setOpenKv = (value: Any) => Object.defineProperty(Deno, "openKv", { value, configurable: true, writable: true });

/** The tables that a file declares, with `defineKRV` or in `openKRV` itself. */
export async function configOf(url: string, made = false): Promise<Config> {
  if (made) return (await import(url)).default;
  let found: Config | undefined;
  hooks.defined = (config) => void (found = config);
  hooks.open = (options) => { found ??= options; return Promise.resolve(nothing); };
  try {
    await import(url);
  } finally {
    hooks.defined = hooks.open = undefined;
  }
  return found ?? wrong(`${decodeURIComponent(new URL(url).pathname)} has no defineKRV that Brisa can read.`);
}
/** Stands for a database while only its options are wanted: any call of it does nothing. */
// deno-lint-ignore no-explicit-any
const nothing: any = new Proxy(() => {}, { get: (_, k) => (k === "then" ? undefined : k === Symbol.asyncIterator ? async function* () {} : nothing), apply: () => Promise.resolve(undefined) });

const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
const secretsOf = (s: Secrets) => ({ key: s.key || random(), pepper: s.pepper || random() });

/** `openKRV` on nothing, moved to `kv`. Answers what an open would have stored about the tables too. */
async function view(config: Config, kv: Deno.Kv, secrets: Secrets) {
  const memory = await openKv(":memory:");
  let now: Any = memory;
  const facade = new Proxy({}, { get: (_, k) => (typeof now[k] === "function" ? now[k].bind(now) : now[k]) });
  setOpenKv(() => Promise.resolve(facade));
  try {
    const db: Any = await krv.openKRV({ tables: config.tables, validators: config.validators, transforms: config.transforms, path: ":memory:", secrets: secretsOf(secrets) } as Any);
    const schemas = await stored(memory);
    now = kv;
    return { db, schemas };
  } finally {
    setOpenKv(openKv);
  }
}
async function stored(kv: Deno.Kv) {
  const all = new Map<string, unknown>();
  for await (const { key, value } of kv.list({ prefix: ["__krv", "schema"] })) all.set(String(key[2]), value);
  return all;
}

export type Open = { db: Any; kv: Deno.Kv; config: Config; shapes: Shape[]; start: Start; fixed: string; pending: string[]; changed: string[]; loose: boolean; applied: Record<string, { name: string; at: number; took: number }> };
let open: Open;
let broken: unknown;

async function begin(start: Start): Promise<Open> {
  if (start.secrets.token) Deno.env.set("DENO_KV_ACCESS_TOKEN", start.secrets.token);
  const kv = await openKv(start.path);
  const own = start.tables ? await configOf(start.tables, start.made) : {}, stands = await stored(kv);
  let config = own, loose = false;
  const names = shapesOf(own).map((s) => s.name);
  if (!names.length || (stands.size && !names.some((n) => stands.has(n)))) {
    const rows = [];
    for await (const { key, value } of kv.list({ prefix: [] })) if (rows.push({ key, value }) >= 5000) break;
    const model = infer(rows);
    loose = model.length > 0 && !model.some((t) => names.includes(t.name));
    // Nothing is checked against a guess.
    if (loose) config = { tables: tablesOf(model) };
  }
  const { db, schemas } = await view(config, kv, start.secrets);
  const applied: Open["applied"] = {};
  for await (const { value } of kv.list<Any>({ prefix: ["__krv", "migrations"] })) applied[value.id] = { name: value.fileName ?? value.id, at: value.appliedAt, took: value.durationMs };
  const pending = [];
  if (!loose) for (const m of start.migrations) {
    if (applied[idOf(m.name)]) continue;
    if ((await import(m.url)).default?.enabled !== false) pending.push(m.name);
  }
  const changed = loose ? [] : [...new Set([...schemas.keys(), ...stands.keys()])].filter((n) => schemas.get(n) !== stands.get(n));
  const fixed = start.fixed || (loose ? "These tables were worked out from the rows, so the rows can only be read."
    : pending.length ? "A migration is pending, so rows can only be read." : changed.length ? "The tables changed since this database was opened last, so rows can only be read." : "");
  return { db, kv, config, shapes: shapesOf(config), start, fixed, pending, changed, loose, applied };
}
/** What is stored of a migration that ran: the name may change after that. */
const idOf = (name: string) => name.slice(0, 15);

/** Values as JSON has them. */
const plain = (value: Any): Any =>
  value instanceof Date ? value.toISOString() : typeof value === "bigint" ? String(value)
  : value instanceof Uint8Array ? `0x${Array.from(value.slice(0, 256), (b) => b.toString(16).padStart(2, "0")).join("")}`
  : Array.isArray(value) ? value.map(plain) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)])) : value;

const tableOf = (name: string): Shape => open.shapes.find((s) => s.name === name) ?? wrong(`There is no table ${name} yet.`);
const writable = () => (open.fixed ? wrong(open.fixed) : open.db);

/** What was typed, as the field holds it. `null` leaves it out. */
const typed = (t: Shape, cells: Record<string, string | null>) => Object.fromEntries(Object.entries(cells).map(([name, text]) => {
  const f = t.fields.find((f) => f.name === name);
  if (text === null || !f) return [name, undefined];
  if (f.plain === "number" || f.plain === "time") { const n = Number(text); return [name, text.trim() && !Number.isNaN(n) ? n : text]; }
  if (f.plain === "boolean") return [name, text === "true" ? true : text === "false" ? false : text];
  if (f.plain === "date") return [name, Number.isNaN(Date.parse(text)) ? wrong(`${t.name}.${name}: this is not a date: ${text}`) : new Date(text)];
  if (f.plain === "bigint") { try { return [name, BigInt(text)]; } catch { return wrong(`${t.name}.${name}: this is not a whole number: ${text}`); } }
  if (f.plain === "json") { try { return [name, JSON.parse(text)]; } catch { return wrong(`${t.name}.${name}: this is not JSON: ${text}`); } }
  return [name, text];
}));

/** What the user wrote in a box, such as `{ status: "paid" }`. */
function evaluate(text: string, what: string): Any {
  try { return (0, eval)(`(${text}\n)`); } catch (e) { return wrong(`${what}: ${(e as Error).message}`); }
}

async function* entries(t: Shape) {
  if (t.single) { const e = await open.kv.get<Row>(t.literals); if (e.value) yield e as Deno.KvEntry<Row>; return; }
  const prefix = t.key.slice(0, t.key.findIndex((p) => p[0] === "{"));
  for await (const e of open.kv.list<Row>({ prefix })) if (e.key[0] !== "__krv" && t.fits(e.key)) yield e;
}

export const methods: Record<string, (a: Any) => Any> = {
  state: ({ places, fixed }: { places: Places; fixed: Record<string, string> }) => ({
    model: modelOf(open.config, places, fixed), validators: Object.keys(open.config.validators ?? {}),
    pending: open.pending, changed: open.changed, loose: open.loose, applied: open.applied,
  }),
  /** Whether it has no rows yet, so opening it for real can do no harm. */
  bare: async () => { for await (const { key } of open.kv.list({ prefix: [] }, { limit: 1 })) return key[0] === "__krv" && !(await rowsLeft()); return true; },
  tables: async () => {
    const out = [];
    for (const t of open.shapes) {
      let count = 0, deleted = 0;
      for await (const { value } of entries(t)) value?.deletedAt ? deleted++ : count++;
      const { literals: _, single: _s, fits: _f, ...rest } = t;
      out.push({ ...rest, count, deleted });
    }
    return out;
  },
  rows: async ({ page: { table, where, filter, reverse, deleted, offset } }) => {
    const t = tableOf(table), at = performance.now(), wanted = where.trim() ? evaluate(where, "where") : {};
    if (!wanted || typeof wanted !== "object") wrong(`This is not an object of values: ${where}`);
    const names = Object.keys(wanted), unknown = names.find((n) => !t.fields.some((f) => f.name === n));
    if (unknown) wrong(`${table} has no field "${unknown}".`);
    const test = filter.trim() ? evaluate(filter, "filter") : undefined;
    if (test && typeof test !== "function") wrong("The filter is a function, as (row) => row.total > 50.");
    const got: Any[] = [];
    if (t.single) { const e = await open.db.get(t.literals, { values: false, deleted }); if (e?.value) got.push(e); }
    else for await (const e of open.db.list(t.literals, { values: false, where: wanted, reverse, deleted, ...(test && { filter: test }) })) { got.push(e); if (got.length > offset + 100) break; }
    return { rows: got.slice(offset, offset + 100).map((e) => ({ key: plain(e.key), values: plain(e.value), version: e.versionstamp })), more: got.length > offset + 100, took: Math.max(1, Math.round(performance.now() - at)), how: "", fixed: open.fixed ? (open.pending.length ? "Read only: a migration is pending" : "Read only") : null };
  },
  save: async ({ table, changes }) => {
    const db = writable(), t = tableOf(table);
    for (const { key, cells, version } of changes) await db.update(key, typed(t, cells), { check: version });
  },
  insert: async ({ table, cells }) => { const db = writable(), t = tableOf(table); return plain(t.single ? (await db.set(t.literals, typed(t, cells)), t.literals) : (await db.insert(t.literals, typed(t, cells), { values: false })).key); },
  refs: async ({ table, key }: { table: string; key: Key }) => {
    const found = [];
    for (const { table: from, field, unset } of tableOf(table).incoming) found.push({ table: from, field, count: (await open.db.list(tableOf(from).literals, { where: { [field]: key.at(-1) } })).length, required: !unset });
    return found;
  },
  delete: ({ key, options }) => writable().delete(key, options),
  restore: ({ key }) => writable().restore(key),
  compare: ({ key, field, plain }) => open.db.compare(key, field, plain),
  purge: () => writable().purge(),
  names: async ({ table }) => {
    const t = tableOf(table), key = t.fields.find((f) => f.key)?.name, label = ["name", "title", "label", "handle", "email"].find((n) => t.fields.some((f) => f.name === n && !/[*#]/.test(f.stored)));
    return key ? (await open.db.list(t.literals, { limit: 100, reverse: true })).map((r: Row) => ({ id: String(r[key]), name: label ? String(r[label] ?? "") : "" })) : [];
  },
  /** How many rows each change of the tables touches, and which have no value that fits. */
  check: async ({ steps, model }: { steps: Step[]; model: Model }) => {
    const out: Record<string, { rows: number; bad: number; values: string[] }> = {};
    for (const s of steps) {
      const at = (out[s.id] = { rows: 0, bad: 0, values: [] as string[] }), t = s.rowsOf && open.shapes.find((x) => x.name === s.rowsOf);
      if (!t) continue;
      const seen = new Set<string>(), f = s.ask?.field, o = s.ask?.old;
      for await (const { value: row } of entries(t)) {
        at.rows++;
        if (!f) continue;
        const v = o ? row[o.name] : undefined;
        const missing = v === undefined || (o && /[*#]/.test(o.stored) && o.stored !== f.stored);
        let bad = missing ? !f.optional : false;
        if (!missing && o && !f.shape && !o.shape && !/[&*#]/.test(o.stored)) {
          if (f.kind === "choice") bad = !f.options!.includes(v);
          else if (f.kind === "number") bad = Number.isNaN(Number(v));
          else if (f.kind === "ref") bad = !(await open.kv.get([...tableById(model, f.ref)!.name.split("."), v])).value;
        }
        if (bad) { at.bad++; if (!missing) seen.add(typeof v === "string" ? v : JSON.stringify(plain(v)) ?? ""); }
      }
      at.values = [...seen].slice(0, 3);
    }
    return out;
  },
  test: () => check(open, entries),
  fill: ({ tables, count }) => (writable(), fill(open, entries, tables, count)),
  /** Everything, also what is noted of the migrations that ran, so they can run again. */
  empty: async () => {
    let keys: Deno.KvKey[] = [];
    const flush = async () => { const op = open.kv.atomic(); for (const key of keys) op.delete(key); await op.commit(); keys = []; };
    for await (const { key } of open.kv.list({ prefix: [] })) if (keys.push(key) === 500) await flush();
    if (keys.length) await flush();
  },
  /** Writes everything to a new file: how a remote one is copied. */
  dump: async ({ to }) => {
    const target = await openKv(to);
    let op = target.atomic(), n = 0;
    for await (const { key, value } of open.kv.list<Any>({ prefix: [] })) {
      op.set(key, value, typeof value?.expireAt === "number" ? { expireIn: Math.max(1, value.expireAt - Date.now()) } : {});
      if (++n % 100 === 0) await op.commit(), op = target.atomic();
    }
    await op.commit();
    target.close();
  },
  /** Opens it as the project does: runs what is pending, or the ones up to a name, checks the rows and builds the indexes. All or nothing. */
  migrate: async ({ upTo }: { upTo?: string }) => {
    const { config, pending, start: { path, secrets } } = open, at = performance.now();
    // The ones after it wait.
    const migrations = open.start.migrations.filter((m) => !upTo || m.name <= upTo || !pending.includes(m.name));
    open.kv.close();
    const db: Any = await krv.openKRV({ ...config, path, migrations: migrations.map((m) => import(m.url)), ...(secrets.key && secrets.pepper && { secrets: { key: secrets.key, pepper: secrets.pepper } }) } as Any);
    void db;
    return Math.max(1, Math.round(performance.now() - at));
  },
  /** deno-krv's own backup file, with the secrets. */
  export: async ({ password }) => {
    if (open.loose || open.pending.length || open.changed.length) wrong("Run what is pending in Tables first.");
    const { path, secrets } = open.start, db: Any = await krv.openKRV({ ...open.config, path, migrations: open.start.migrations.map((m) => import(m.url)), ...(secrets.key && secrets.pepper && { secrets }) } as Any);
    return await db.backup(password);
  },
  import: async ({ bytes, password }) => {
    const { path, secrets } = open.start;
    open.kv.close();
    const db: Any = await krv.openKRV({ ...open.config, path, migrations: open.start.migrations.map((m) => import(m.url)), ...(secrets.key && secrets.pepper && { secrets }) } as Any);
    await db.restoreBackup(bytes, password);
  },
  /** Runs a call of the project where any `openKRV` gives this database. */
  run: async ({ url, write }: { url: string; write: boolean }) => {
    const log: string[] = [], used: Record<string, "read" | "changed"> = {}, at = performance.now();
    const text = (x: unknown) => (typeof x === "string" ? x : x instanceof Error ? x.message : JSON.stringify(plain(x), null, 2) ?? "undefined");
    const print = (...a: unknown[]) => void log.push(a.map(text).join(" "));
    Object.assign(console, { log: print, info: print, warn: print, error: print, debug: print });
    hooks.open = () => Promise.resolve(guarded(write, used));
    const value = (await import(url)).default, list = value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];
    const rows = list.slice(0, 2000).map((r) => (r && typeof r === "object" && !(r instanceof Date) && !Array.isArray(r) ? plain(r) : { value: plain(r) }));
    const json = value === undefined ? "undefined" : JSON.stringify(plain(value), null, 2) ?? "undefined";
    return { rows, json: json.length > 2e6 ? `${json.slice(0, 2e6)}\n…` : json, took: Math.max(1, Math.round(performance.now() - at)), log, used,
      empty: value === undefined ? (log.length ? "Done. See Console." : "Done, with no answer.") : value === null ? "null: there is no such row." : rows.length ? "" : "No rows." };
  },
};
async function rowsLeft() {
  for await (const { key } of open.kv.list({ prefix: [] })) if (key[0] !== "__krv") return true;
  return false;
}

const WRITES = /^(insert|set|update|delete|restore|purge|restoreBackup)$/;
/** The database for a call: notes the tables it uses, and stops before the first change unless it may write. */
function guarded(write: boolean, used: Record<string, "read" | "changed">) {
  const use = (key: Any, how: "read" | "changed") => {
    const parts = Array.isArray(key) ? key : [key], t = open.shapes.find((s) => s.fits(parts)) ?? open.shapes.find((s) => JSON.stringify(s.literals) === JSON.stringify(parts));
    if (t && used[t.name] !== "changed") used[t.name] = how;
    return t;
  };
  return new Proxy(open.db, { get: (db, k: string) => {
    if (typeof db[k] !== "function" || k === "then") return db[k];
    if (k === "close") return () => {};
    return (...a: Any[]) => {
      if (WRITES.test(k)) {
        if (open.fixed) wrong(open.fixed);
        if (!write) throw new Failure({ kind: "writes", call: k });
      }
      const t = use(a[0], WRITES.test(k) ? "changed" : "read");
      for (const e of Object.values(a[1]?.expand ?? {}) as Any[]) {
        if (typeof e === "object" && e?.from) use(e.from.split(".").slice(0, -1), "read");
        else { const ref = t?.fields.find((f) => f.name === e)?.ref; if (ref) use(open.shapes.find((s) => s.name === ref)!.literals, "read"); }
      }
      return db[k](...a);
    };
  } });
}

// deno-lint-ignore no-explicit-any
const self = globalThis as any;
let ready: Promise<void>;
self.onmessage = async ({ data: { id, method, args } }: { data: { id: number; method: string; args: Any } }) => {
  try {
    if (method === "start") { ready = begin(args).then((o) => void (open = o), (e) => void (broken = e)); await ready; if (broken) throw broken; return self.postMessage({ id, value: null }); }
    if (method === "path") {
      let path: unknown;
      hooks.open = (options) => { path = options.path ?? null; return Promise.resolve(nothing); };
      await import(args.url);
      return self.postMessage({ id, value: path ?? null });
    }
    if (method === "applied") {
      if (args.token) Deno.env.set("DENO_KV_ACCESS_TOKEN", args.token);
      const kv = await openKv(args.path), all = [];
      for await (const { value } of kv.list<Any>({ prefix: ["__krv", "migrations"] })) all.push(value.id);
      kv.close();
      return self.postMessage({ id, value: all });
    }
    if (method === "path of" || method === "migrations of") {
      const value = await (await import(args.url)).default;
      if (method === "path of") return self.postMessage({ id, value: value instanceof URL ? value.href : typeof value === "string" ? value : null });
      const all = await Promise.all(value);
      return self.postMessage({ id, value: all.map((m) => String((m.default ?? m).url)) });
    }
    await ready;
    self.postMessage({ id, value: await methods[method](args) ?? null });
  } catch (e) {
    self.postMessage({ id, error: failureOf(e) });
  }
};
// A call may leave a promise that fails later: it is not the worker's end.
self.addEventListener("unhandledrejection", (e: Any) => e.preventDefault());
