/** Copies of a database next to it, in a folder that git ignores: `backups/<name>--<time>.db`, each with a small file that says why. */
import { basename, dirname, join } from "node:path";
import { changedRows, countRows, exists, readText, remove, snapshot, writeText } from "./disk.ts";

export type Saved = { name: string; at: number; why: string; auto: boolean; rows: number };
const folderOf = (path: string) => join(dirname(path), "backups");
const PARTS = ["", ".secrets", ".json"];

export function list(path: string): Saved[] {
  const folder = folderOf(path), out: Saved[] = [];
  let all: Iterable<Deno.DirEntry> = [];
  try { all = [...Deno.readDirSync(folder)]; } catch { /* None was made. */ }
  for (const e of all) {
    if (!e.name.startsWith(`${basename(path)}--`) || !e.name.endsWith(".db.json")) continue;
    const name = e.name.slice(0, -5);
    try { if (exists(join(folder, name))) out.push({ ...JSON.parse(readText(join(folder, e.name))!), name }); } catch { /* Not one of these. */ }
  }
  return out.sort((a, b) => b.at - a.at);
}
export const pathOf = (path: string, name: string) => {
  if (!list(path).some((b) => b.name === name)) throw new Error("This backup is not there any more.");
  return join(folderOf(path), name);
};

/** With how many rows are different now. */
export const shown = (path: string) => list(path).map((b) => {
  const file = join(folderOf(path), b.name);
  return { name: b.name, at: b.at, why: b.why, rows: b.rows, size: exists(file)?.size ?? 0, since: exists(path) ? changedRows(path, file) : 0 };
});

export async function make(path: string, why: string, auto: boolean, keep: number): Promise<string> {
  const folder = folderOf(path), at = Date.now(), name = `${basename(path)}--${new Date(at).toISOString().replace(/[:.]/g, "-")}.db`;
  Deno.mkdirSync(folder, { recursive: true });
  if (!exists(join(folder, ".gitignore"))) writeText(join(folder, ".gitignore"), "*\n");
  await snapshot(path, join(folder, name));
  // Last, as one without it is not listed.
  writeText(join(folder, `${name}.json`), JSON.stringify({ at, why, auto, rows: countRows(join(folder, name)) }));
  for (const b of list(path).filter((b) => b.auto).slice(Math.max(1, keep))) drop(path, b.name);
  return name;
}
export function drop(path: string, name: string) {
  const file = pathOf(path, name);
  for (const part of [...PARTS, "-wal", "-shm"].reverse()) remove(file + part);
}

/** They follow a database to its new name, or they could not be found again. */
export function moved(from: string, to: string) {
  const was = folderOf(from), now = folderOf(to);
  for (const { name } of list(from)) {
    const next = basename(to) + name.slice(basename(from).length);
    Deno.mkdirSync(now, { recursive: true });
    if (!exists(join(now, ".gitignore"))) writeText(join(now, ".gitignore"), "*\n");
    // The one that tells of it last, as one without it is not listed.
    for (const part of PARTS) if (exists(join(was, name + part))) Deno.renameSync(join(was, name + part), join(now, next + part));
  }
}

/** Whether the first opening of the day should make one. */
export function due(path: string): boolean {
  const last = list(path)[0], today = new Date().setHours(0, 0, 0, 0);
  if (last && last.at >= today) return false;
  return last ? changedRows(path, join(folderOf(path), last.name)) > 0 : countRows(path) > 0;
}
