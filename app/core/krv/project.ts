/** Where a project has its deno-krv code, and what this computer remembers of its databases. */
import { dirname, isAbsolute, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { exists, isKv, readText, writeText } from "./disk.ts";
import type { Places } from "./shape.ts";
import { sourceOf, type Model } from "./model.ts";
import type { Files } from "./source.ts";

export type Paths = { tables: string; migrations: string; app: string };
export const DEFAULT: Paths = { tables: "krv/tables.ts", migrations: "krv/migrations", app: "krv/mod.ts" };
export type Options = { /** Its setup was done, here. */ ready: boolean; name: string; /** Which list of migrations it has, when the app has more. Empty is the one it ran. */ environment: string; readOnly: boolean; confirm: string; before: string; daily: string; keep: number | null; /** Seconds between looks at what changed. 0 is never. */ refresh: number | null; secrets: "file" | "env" | "typed"; keyName: string; pepperName: string };
export const OPTIONS: Options = { ready: false, name: "", environment: "", readOnly: false, confirm: "", before: "", daily: "", keep: null, refresh: null, secrets: "file", keyName: "KRV_KEY", pepperName: "KRV_PEPPER" };
export type Copy = { of: string; name: string; ofName: string; ahead: boolean; /** The text of each file when it was copied. */ files: Record<string, string> };
export type State = {
  /** Files opened or made here, from the root or absolute. */
  files: string[];
  hidden: string[];
  remotes: Record<string, string>;
  copies: Record<string, Copy>;
  options: Record<string, Partial<Options>>;
  /** Where the tables of a file that nothing describes are drawn. */
  places: Record<string, Places>;
};

const SKIP = /^(node_modules|vendor|dist|build|target|coverage|\..*)$/;
/** The TypeScript files of a project that a search should read. */
export function* sources(dir: string, depth = 0): Generator<string> {
  let all;
  try { all = [...Deno.readDirSync(dir)]; } catch { return; }
  for (const e of all.sort((a, b) => a.name.localeCompare(b.name))) if (e.isFile && /\.(ts|tsx|mts|js|mjs)$/.test(e.name) && !/(\.d\.ts|[._]test\.\w+)$/.test(e.name)) yield join(dir, e.name);
  if (depth < 8) for (const e of all) if (e.isDirectory && !SKIP.test(e.name)) yield* sources(join(dir, e.name), depth + 1);
}

/** The Deno KV databases in a project, also those that a `.gitignore` hides. */
export function databaseFiles(place: Place): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    let all: Deno.DirEntry[];
    try { all = [...Deno.readDirSync(dir)]; } catch { return; }
    for (const e of all) {
      if (e.isFile && /^[^.]+$|\.(db|sqlite3?|kv)$/.test(e.name) && isKv(join(dir, e.name))) out.push(place.rel(join(dir, e.name)));
      if (e.isDirectory && depth < 5 && e.name !== "backups" && !SKIP.test(e.name)) walk(join(dir, e.name), depth + 1);
    }
  };
  walk(place.root, 0);
  return out;
}

export type ImportMap = { imports?: Record<string, string>; scopes?: Record<string, Record<string, string>> };
/** What `specifier` leads to from a file, as Deno has it. */
export function leads(map: ImportMap, from: string, specifier: string): string {
  if (/^\.{0,2}\//.test(specifier)) return new URL(specifier, from).href;
  const { imports = {}, scopes = {} } = map;
  for (const of of [...Object.keys(scopes).filter((s) => from.startsWith(s)).sort((a, b) => b.length - a.length).map((s) => scopes[s]), imports]) {
    if (of[specifier]) return of[specifier];
    const under = Object.keys(of).filter((k) => k.endsWith("/") && specifier.startsWith(k)).sort((a, b) => b.length - a.length)[0];
    if (under) return of[under] + specifier.slice(under.length);
  }
  return specifier;
}

/** A project, or a copy of its files where changes of the tables are tried. */
export class Place {
  /** `of` is the project of a copy, whose code runs from `run`: there, what the project names in full leads to the copy too. */
  constructor(readonly root: string, readonly map: ImportMap = {}, readonly of?: Place, readonly run = root) {}
  /** The imports that count of a file, when what Brisa needs of it is less than the whole. */
  only: Record<string, string[] | undefined> = {};
  at = (path: string) => (isAbsolute(path) ? path : join(this.root, path));
  /** From the root, with `/`. */
  rel = (path: string) => { const r = relative(this.root, path); return r.startsWith("..") || isAbsolute(r) ? path : r.replaceAll("\\", "/"); };
  read = (path: string) => readText(this.at(path));
  files: Files = {
    read: this.read,
    resolve: (from, specifier) => {
      const to = leads(this.map, pathToFileURL((this.of ?? this).at(from)).href, specifier);
      if (!to.startsWith("file:")) return;
      const file = (this.of ?? this).rel(fileURLToPath(to.replace(/[?#].*$/, "")));
      return isAbsolute(file) ? undefined : file;
    },
  };
  /** Where a file runs from. One that a copy does not have is the project's. */
  url = (file: string) => pathToFileURL(!this.of || this.read(file) !== undefined ? join(this.run, file) : this.of.at(file)).href;
  target = (from: string, specifier: string) => { const file = this.files.resolve(from, specifier); return file ? this.url(file) : leads(this.map, pathToFileURL((this.of ?? this).at(from)).href, specifier); };
  /** The folder that the app runs in, which its paths are from: the nearest one with a `deno.json`. */
  folderOf(file: string) {
    for (let dir = dirname(file); dir !== "."; dir = dirname(dir)) if (["deno.json", "deno.jsonc", "package.json"].some((f) => exists(this.at(join(dir, f))))) return dir;
    return "";
  }
  /** How a file imports another. */
  specifier = (from: string, to: string) => { const r = relative(dirname(this.at(from)), this.at(to)).replaceAll("\\", "/"); return r.startsWith(".") ? r : `./${r}`; };
  diagram = (paths: Paths) => `${folder(paths.tables)}diagram.json`;
  places = (paths: Paths): Places => { try { return JSON.parse(this.read(this.diagram(paths)) ?? "{}"); } catch { return {}; } };
  /** The migrations that the app itself has in its list, when that is not simply its folder. All of them if it has more lists. */
  listed?: string[];
  /** The names of those lists, when there is more than one, and the one that counts here. */
  environments: { all: string[]; now: string } = { all: [], now: "" };
  migrations(paths: Paths) {
    if (this.listed) return [...new Set(this.listed)].map((file) => ({ name: file.replace(/^.*\/|\.\w+$/g, ""), file })).sort((a, b) => a.name.localeCompare(b.name));
    try {
      return [...Deno.readDirSync(this.at(paths.migrations))].filter((e) => e.isFile && MIGRATION.test(e.name)).map((e) => ({ name: e.name.replace(/\.\w+$/, ""), file: `${paths.migrations}/${e.name}` })).sort((a, b) => a.name.localeCompare(b.name));
    } catch { return []; }
  }
  /** The files that one imports from the project, and itself. */
  graph(file: string, found = new Map<string, string>()): Map<string, string> {
    const text = found.has(file) ? undefined : this.read(file);
    if (text === undefined) return found;
    found.set(file, text);
    for (const to of this.only[file] ?? [...text.matchAll(/(?:from|import)\s*\(?\s*["']([^"'\n]+)["']/g)].map((m) => this.files.resolve(file, m[1]))) if (to) this.graph(to, found);
    return found;
  }
  /** Changes when the code that a database needs does. */
  signature(paths: Paths) {
    const files = [...this.graph(paths.tables).keys(), ...this.graph(paths.app).keys(), ...this.migrations(paths).map((m) => m.file)];
    return [...new Set(files)].map((f) => { const s = exists(this.at(f)); return `${f}:${s?.mtime?.getTime()}:${s?.size}`; }).join("|");
  }
}
export const folder = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

const MIGRATION = /^\d{4}-\d{2}-\d{2}--\d{3}.*\.(ts|mts|js|mjs)$/;
/** Every file of the project that could have the tables or open the database, and the folders with migrations. The nearest to the root first. */
export function scan(place: Place): { tables: string[]; app: string[]; migrations: string[] } {
  const tables: string[] = [], app: string[] = [], migrations = new Set<string>();
  for (const file of sources(place.root)) {
    if (MIGRATION.test(file.replace(/^.*[\\/]/, ""))) { migrations.add(folder(place.rel(file)).slice(0, -1)); continue; }
    if ((exists(file)?.size ?? 0) > 500_000) continue;
    const code = readText(file) ?? "";
    if (!code.includes("deno-krv")) continue;
    if (/\bdefineKRV\s*(<[^(]*>)?\(/.test(code)) tables.push(place.rel(file));
    if (/\bopenKRV\s*(<[^(]*>)?\(/.test(code)) app.push(place.rel(file));
  }
  const near = (all: Iterable<string>) => [...all].sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
  return { tables: near(tables), app: near(app), migrations: near(migrations) };
}
/** The paths of `brisa.json`, or else what the code of the project says. */
export async function findPaths(place: Place): Promise<Paths> {
  let own: Partial<Paths> = {};
  const text = place.read("brisa.json");
  if (text) own = (await import("jsonc-parser")).parse(text)?.krv ?? {};
  const inside = (p: unknown): p is string => typeof p === "string" && !!p && !isAbsolute(p) && !p.split("/").includes("..");
  const { tables: t, migrations: m, app: a } = own;
  const found: Partial<Paths> = { ...(inside(t) && { tables: t }), ...(inside(m) && { migrations: m }), ...(inside(a) && { app: a }) };
  if (!found.tables || !found.app) {
    const { tables: defines, app: opens } = scan(place);
    // The one nearest to the root, unless the usual one is there.
    const best = (all: string[], usual: string) => all.includes(usual) ? usual : all[0];
    found.app ??= best(opens, DEFAULT.app);
    found.tables ??= best(defines, DEFAULT.tables) ?? found.app;
  }
  if (!found.migrations && found.app) found.migrations = (await import("./source.ts")).migrationsOf(place.files, found.app);
  const base = found.tables ? folder(found.tables) : "krv/";
  return { tables: found.tables ?? DEFAULT.tables, app: found.app ?? `${base}mod.ts`, migrations: found.migrations ?? `${base}migrations` };
}

/** Writes them in `brisa.json`, for everyone who has the project. */
export async function savePaths(place: Place, paths: Paths) {
  const { applyEdits, modify } = await import("jsonc-parser"), text = place.read("brisa.json") ?? "{}\n";
  writeText(place.at("brisa.json"), applyEdits(text, modify(text, ["krv"], paths, { formattingOptions: { insertSpaces: true, tabSize: 2 } })));
}

export const diagramText = (places: Places) => `{\n${Object.entries(places).map(([name, at]) => `  ${JSON.stringify(name)}: [${at.map(Math.round).join(", ")}]`).join(",\n")}\n}\n`;
const VALIDATORS = `/** Types of your own, by name. */
export const validators = {
  email: ["string", (v: string) => v.includes("@")],
  "min(n)": ["number", (v: number, { n }: { n: number }) => v >= n],
} as const;
`;
/** The files of a project's first tables. */
export function firstFiles(place: Place, paths: Paths, model: Model, database: string): Record<string, string> {
  const validators = `${folder(paths.tables)}validators.ts`, out: Record<string, string> = { [paths.tables]: sourceOf(model, "validators") };
  if (place.read(validators) === undefined) out[validators] = VALIDATORS;
  if (place.read(paths.app) === undefined) out[paths.app] = `import { openKRV } from "@da/deno-krv";
import { config } from ${JSON.stringify(place.specifier(paths.app, paths.tables))};

export const db = await openKRV({
  ...config,
  path: Deno.env.get("KRV_PATH") ?? ${JSON.stringify(isAbsolute(database) ? database : `./${database}`)},
  migrations: [],
});
`;
  return out;
}
/** `deno.json` with what deno-krv needs, or only Deno KV. Nothing when it is there. */
export async function denoConfig(place: Place, krv = true): Promise<Record<string, string>> {
  const file = ["deno.json", "deno.jsonc"].find((f) => place.read(f) !== undefined) ?? "deno.json", text = place.read(file) ?? "{}\n";
  const { applyEdits, modify, parse } = await import("jsonc-parser"), now = parse(text) ?? {}, formattingOptions = { insertSpaces: true, tabSize: 2 };
  let next = text;
  if (krv && !now.imports?.["@da/deno-krv"] && !now.importMap) next = applyEdits(next, modify(next, ["imports", "@da/deno-krv"], "jsr:@da/deno-krv@^1.5.3", { formattingOptions }));
  if (!now.unstable?.includes("kv")) next = applyEdits(next, now.unstable ? modify(next, ["unstable", now.unstable.length], "kv", { formattingOptions, isArrayInsertion: true }) : modify(next, ["unstable"], ["kv"], { formattingOptions }));
  return next === text ? {} : { [file]: next };
}
