/** Database files as SQLite sees them: copies that are whole while something writes, and counting without opening them as Deno KV. */
import * as sqlite from "node:sqlite";
import { dirname, join } from "node:path";

const { DatabaseSync } = sqlite;
type Database = InstanceType<typeof DatabaseSync>;
/** Copies while others write. Deno has it since 2.6. */
const backup: typeof sqlite.backup = (...a) => {
  if (!sqlite.backup) throw new Error(`Backups and changes of tables need Deno 2.6 or newer. This project uses ${Deno.version.deno}.`);
  return sqlite.backup(...a);
};

export const exists = (path: string) => { try { return Deno.statSync(path); } catch { return undefined; } };
/** The folder that a file goes in. */
export const makeFolder = (path: string) => { if (!exists(dirname(path))) Deno.mkdirSync(dirname(path), { recursive: true }); };
export const readText = (path: string) => { try { return Deno.readTextFileSync(path); } catch (e) { if (e instanceof Deno.errors.NotFound || e instanceof Deno.errors.NotADirectory) return undefined; throw e; } };
/** Never half written: another program may read it. */
export function writeText(path: string, text: string) {
  makeFolder(path);
  const temporary = `${path}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  Deno.writeTextFileSync(temporary, text);
  try { const { mode } = Deno.statSync(path); if (mode !== null && Deno.build.os !== "windows") Deno.chmodSync(temporary, mode & 0o777); } catch { /* It is new. */ }
  Deno.renameSync(temporary, path);
}
export const remove = (path: string) => { try { Deno.removeSync(path, { recursive: true }); } catch (e) { if (!(e instanceof Deno.errors.NotFound)) throw e; } };

/**
 * Whether a file is a Deno KV database. Only SQLite opens it: closing a file that Deno opened drops the locks that this
 * process has on it, and then another program that closes the database deletes its log under the connection here.
 */
export function isKv(path: string) {
  try {
    return read(path, (db) => !!db.prepare("select 1 from sqlite_master where name = 'kv'").get() && !!db.prepare("select 1 from sqlite_master where name = 'data_version'").get());
  } catch { return false; }
}

export function read<T>(path: string, get: (db: Database) => T): T {
  const db = new DatabaseSync(path, { readOnly: true });
  try { return get(db); } finally { db.close(); }
}

/** Goes up with each change of a database, whoever makes it. */
export const versionOf = (path: string) => `${exists(path)?.ino} ${read(path, (db) => (db.prepare("select version from data_version").get() as { version: number }).version)}`;

/** Copies a database that may be open and changing. */
export async function snapshot(from: string, to: string) {
  makeFolder(to);
  const db = new DatabaseSync(from, { readOnly: true });
  try { await backup(db, to); } finally { db.close(); }
  if (exists(`${from}.secrets`)) Deno.copyFileSync(`${from}.secrets`, `${to}.secrets`);
}
const PARTS = ["", "-wal", "-shm"];
/** Makes a database what a copy is, in one step, also for a program that has it open. */
export async function replace(path: string, by: string) {
  const db = new DatabaseSync(by, { readOnly: true });
  try { await backup(db, path); } finally { db.close(); }
  if (exists(`${by}.secrets`)) Deno.copyFileSync(`${by}.secrets`, `${path}.secrets`);
}
export function removeDatabase(path: string) { for (const part of [...PARTS, ".secrets", ".lock"]) remove(path + part); }
export function moveDatabase(from: string, to: string) {
  makeFolder(to);
  for (const part of [...PARTS, ".secrets"]) if (exists(from + part)) Deno.renameSync(from + part, to + part);
}

/** deno-krv's own entries, which are not rows: their key starts with `__krv`. */
const ROWS = "substr(k, 1, 7) <> x'025F5F6B727600' and (expiration_ms < 0 or expiration_ms > unixepoch() * 1000)";
export const countRows = (path: string) => read(path, (db) => (db.prepare(`select count(*) n from kv where ${ROWS}`).get() as { n: number }).n);
const order = (a: Uint8Array, b: Uint8Array) => {
  for (let i = 0; i < a.length && i < b.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
};
/** How many rows are only in one of two databases, or not the same. Both are read once, side by side. */
export function changedRows(path: string, other: string): number {
  type Entry = { k: Uint8Array; v: Uint8Array };
  const all = (db: Database) => db.prepare(`select k, v from kv where ${ROWS} order by k`).iterate() as unknown as Iterator<Entry>;
  return read(path, (mine) => read(other, (theirs) => {
    const a = all(mine), b = all(theirs);
    let x = a.next(), y = b.next(), n = 0;
    while (!x.done || !y.done) {
      const o = x.done ? 1 : y.done ? -1 : order(x.value.k, y.value.k);
      if (o || order(x.value.v, y.value.v)) n++;
      if (o <= 0) x = a.next();
      if (o >= 0) y = b.next();
    }
    return n;
  }));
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
  const file = join(dirname(path), ".gitignore"), name = path.slice(dirname(path).length + 1), bytes = exists(file) && Deno.readFileSync(file);
  // One in another encoding is not written over.
  const text = bytes ? new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) : "";
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const end = text.includes("\r\n") ? "\r\n" : "\n";
  if (["*", "*.db*", `${name}*`, `/${name}*`].some((l) => lines.includes(l))) return;
  writeText(file, `${text}${text && !text.endsWith("\n") ? end : ""}${name}*${end}`);
}
