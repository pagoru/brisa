/** Database files as SQLite sees them: copies that are whole while something writes, and counting without opening them as Deno KV. */
import { backup, DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";

export const exists = (path: string) => { try { return Deno.statSync(path); } catch { return undefined; } };
export const readText = (path: string) => { try { return Deno.readTextFileSync(path); } catch (e) { if (e instanceof Deno.errors.NotFound || e instanceof Deno.errors.NotADirectory) return undefined; throw e; } };
/** Never half written: another program may read it. */
export function writeText(path: string, text: string) {
  Deno.mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  Deno.writeTextFileSync(temporary, text);
  try { const { mode } = Deno.statSync(path); if (mode !== null && Deno.build.os !== "windows") Deno.chmodSync(temporary, mode & 0o777); } catch { /* It is new. */ }
  Deno.renameSync(temporary, path);
}
export const remove = (path: string) => { try { Deno.removeSync(path, { recursive: true }); } catch (e) { if (!(e instanceof Deno.errors.NotFound)) throw e; } };

/** Whether a file is a Deno KV database. */
export function isKv(path: string) {
  try {
    using file = Deno.openSync(path);
    const head = new Uint8Array(16);
    file.readSync(head);
    if (!new TextDecoder().decode(head).startsWith("SQLite format 3")) return false;
  } catch { return false; }
  return read(path, (db) => !!db.prepare("select 1 from sqlite_master where name = 'kv'").get() && !!db.prepare("select 1 from sqlite_master where name = 'data_version'").get());
}

function read<T>(path: string, get: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(path, { readOnly: true });
  try { return get(db); } finally { db.close(); }
}

/** Copies a database that may be open and changing. */
export async function snapshot(from: string, to: string) {
  Deno.mkdirSync(dirname(to), { recursive: true });
  const db = new DatabaseSync(from, { readOnly: true });
  try { await backup(db, to); } finally { db.close(); }
  if (exists(`${from}.secrets`)) Deno.copyFileSync(`${from}.secrets`, `${to}.secrets`);
}
const PARTS = ["", "-wal", "-shm"];
/** Puts a copy in place of a database that nothing here has open. */
export function replace(path: string, by: string) {
  Deno.copyFileSync(by, `${path}.restoring`);
  for (const part of PARTS.slice(1)) remove(path + part);
  Deno.renameSync(`${path}.restoring`, path);
  if (exists(`${by}.secrets`)) Deno.copyFileSync(`${by}.secrets`, `${path}.secrets`);
}
export function removeDatabase(path: string) { for (const part of [...PARTS, ".secrets", ".lock"]) remove(path + part); }
export function moveDatabase(from: string, to: string) {
  Deno.mkdirSync(dirname(to), { recursive: true });
  for (const part of [...PARTS, ".secrets"]) if (exists(from + part)) Deno.renameSync(from + part, to + part);
}

/** deno-krv's own entries, which are not rows: their key starts with `__krv`. */
const ROWS = "substr(k, 1, 7) <> x'025F5F6B727600' and (expiration_ms < 0 or expiration_ms > unixepoch() * 1000)";
export const countRows = (path: string) => read(path, (db) => (db.prepare(`select count(*) n from kv where ${ROWS}`).get() as { n: number }).n);
/** How many rows are only in one of two databases, or not the same. */
export function changedRows(path: string, other: string) {
  return read(path, (db) => {
    db.prepare("attach database ? as other").run(other);
    const mine = ROWS.replaceAll(/\bk\b/g, "a.k").replaceAll("expiration_ms", "a.expiration_ms");
    const n = (one: string, two: string, same: string) => (db.prepare(`select count(*) n from ${one}.kv a left join ${two}.kv b on a.k = b.k where ${mine} and (b.k is null ${same})`).get() as { n: number }).n;
    return n("main", "other", "or a.v <> b.v") + n("other", "main", "");
  });
}

/** `<path>.secrets` of deno-krv: a head of five bytes, then the key and the pepper. */
export function secretsOf(path: string) {
  let bytes;
  try { bytes = Deno.readFileSync(`${path}.secrets`); } catch { return {}; }
  if (bytes.length !== 69) return {};
  const hex = (from: number) => Array.from(bytes.subarray(from, from + 32), (b) => b.toString(16).padStart(2, "0")).join("");
  return { key: hex(5), pepper: hex(37) };
}

/** The variables of a `.env` file. */
export function envOf(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of (readText(path) ?? "").split(/\r?\n/)) {
    const [, name, value] = /^\s*(?:export\s+)?([\w.]+)\s*=\s*(.*?)\s*$/.exec(line) ?? [];
    if (name) out[name] = /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value.replace(/\s+#.*$/, "");
  }
  return out;
}

/** Keeps a new database out of git, in the `.gitignore` of its folder. */
export function ignore(path: string) {
  const file = join(dirname(path), ".gitignore"), name = path.slice(dirname(path).length + 1), text = readText(file) ?? "";
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  if (["*", "*.db*", `${name}*`, `/${name}*`].some((l) => lines.includes(l))) return;
  writeText(file, `${text}${text && !text.endsWith("\n") ? "\n" : ""}${name}*\n`);
}
