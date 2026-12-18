/** Finds the rules and the uses of a class or an id in the files of a project. Plain Node APIs. */
import { execFile } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { hasNames, type NameKind, type NameQuery, namesIn } from "./classText.ts";
import { SKIP } from "./stylesheets.ts";
import type { Spot } from "./usages.ts";

const MAX_BYTES = 1_000_000;
const MAX_FILES = 20_000;
const MAX_SPOTS = 1000;
/** How long one turn may take, so a request from the typing never waits longer. */
const TURN_MS = 25;

/** `[from, to]` of each place, by what is found there. */
type Places = Map<string, [number, number][]>;
const keyOf = (wanted: string, kind: NameKind, name: string) => `${wanted} ${kind} ${name}`;

function placesOf(path: string, text: string): Places {
  const places: Places = new Map();
  for (const [wanted, found] of Object.entries(namesIn(path, text))) {
    for (const { name, kind, from, to } of found) {
      const key = keyOf(wanted, kind, name);
      const list = places.get(key);
      if (list) list.push([from, to]);
      else places.set(key, [[from, to]]);
    }
  }
  return places;
}

function spotsOf(path: string, text: string, places: [number, number][]): Spot[] {
  return places.map(([from, to]) => {
    const start = text.lastIndexOf("\n", from - 1) + 1;
    const end = text.indexOf("\n", from);
    return {
      path,
      line: text.slice(0, start).split("\n").length,
      column: from - start,
      length: to - from,
      text: text.slice(start, end < 0 ? undefined : end).replace(/\r$/, ""),
    };
  });
}

/** What git knows and does not ignore; `undefined` outside a repository. */
const listed = (root: string) =>
  new Promise<string[] | undefined>((done) =>
    execFile("git", ["-C", root, "ls-files", "-co", "--exclude-standard", "-z"], { maxBuffer: 1 << 27 }, (error, out) =>
      done(error ? undefined : [...new Set(out.split("\0"))].filter(Boolean)))
  ).catch(() => undefined);

function walk(root: string, dir = "", found: string[] = []) {
  let entries;
  try {
    entries = readdirSync(join(root, dir), { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isFile()) found.push(path);
    else if (entry.isDirectory() && !SKIP.has(entry.name) && found.length < MAX_FILES * 5) walk(root, path, found);
  }
  return found;
}

export class ClassUses {
  private parsed = new Map<string, { stamp: string; places: Places }>();
  /** Searches that are not done yet, by request. */
  private running = new Map<number, { files: string[]; at: number; spots: Spot[] }>();

  constructor(private root: string) {}

  private async files() {
    const all = (await listed(this.root)) ?? walk(this.root);
    const files = all
      .filter((file) => hasNames(file) && !file.split("/").slice(0, -1).some((folder) => SKIP.has(folder)))
      .slice(0, MAX_FILES).map((file) => join(this.root, file));
    const known = new Set(files);
    for (const file of this.parsed.keys()) if (!known.has(file)) this.parsed.delete(file);
    return files;
  }

  /** Reads a file again only when it changed. */
  private search(file: string, key: string): Spot[] {
    try {
      const { mtimeMs, size } = statSync(file);
      if (size > MAX_BYTES) return [];
      const stamp = `${mtimeMs}:${size}`;
      let known = this.parsed.get(file);
      let text: string | undefined;
      if (known?.stamp !== stamp) {
        text = readFileSync(file, "utf8");
        known = { stamp, places: placesOf(file, text) };
        this.parsed.set(file, known);
      }
      const places = known!.places.get(key);
      return places ? spotsOf(file, text ?? readFileSync(file, "utf8"), places) : [];
    } catch {
      // Gone or unreadable.
      return [];
    }
  }

  /** One turn of a search. `undefined`: not done, ask again with the same `id`. `buffers` holds unsaved text. */
  async find(id: number, query: NameQuery, buffers: Record<string, string>, turn = TURN_MS): Promise<Spot[] | undefined> {
    let run = this.running.get(id);
    if (!run) {
      // A newer search replaces one nobody waits for.
      this.running.clear();
      run = { files: await this.files(), at: 0, spots: [] };
      this.running.set(id, run);
    }
    const key = keyOf(query.wanted, query.kind, query.name);
    const until = performance.now() + turn;
    while (run.at < run.files.length && run.spots.length < MAX_SPOTS) {
      const file = run.files[run.at++];
      const text = buffers[file];
      run.spots.push(...(text === undefined ? this.search(file, key) : spotsOf(file, text, placesOf(file, text).get(key) ?? [])));
      if (performance.now() > until) break;
    }
    if (run.at < run.files.length && run.spots.length < MAX_SPOTS) return undefined;
    this.running.delete(id);
    return run.spots.slice(0, MAX_SPOTS).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line || a.column - b.column));
  }
}
