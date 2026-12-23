/** Where a project has its deno-krv code, and what this computer remembers of its databases. */
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { exists, readText, writeText } from "./disk.ts";
import type { Places } from "./shape.ts";
import { sourceOf, type Model } from "./model.ts";
import type { Files } from "./source.ts";

export type Paths = { tables: string; migrations: string; app: string };
export const DEFAULT: Paths = { tables: "krv/tables.ts", migrations: "krv/migrations", app: "krv/mod.ts" };
export type Options = { name: string; readOnly: boolean; confirm: string; before: string; daily: string; keep: number | null; secrets: "file" | "env" | "typed"; keyName: string; pepperName: string };
export const OPTIONS: Options = { name: "", readOnly: false, confirm: "", before: "", daily: "", keep: null, secrets: "file", keyName: "KRV_KEY", pepperName: "KRV_PEPPER" };
export type Copy = { of: string; name: string; ofName: string; ahead: boolean; stale: boolean; /** The text of each file when it was copied. */ files: Record<string, string> };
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
function* sources(dir: string, depth = 0): Generator<string> {
  let all;
  try { all = [...Deno.readDirSync(dir)]; } catch { return; }
  for (const e of all.sort((a, b) => a.name.localeCompare(b.name))) if (e.isFile && /\.(ts|tsx|mts|js|mjs)$/.test(e.name) && !/(\.d\.ts|[._]test\.\w+)$/.test(e.name)) yield join(dir, e.name);
  if (depth < 8) for (const e of all) if (e.isDirectory && !SKIP.test(e.name)) yield* sources(join(dir, e.name), depth + 1);
}

/** A project, or a copy of its files where changes of the tables are tried. */
export class Place {
  constructor(readonly root: string) {}
  at = (path: string) => (isAbsolute(path) ? path : join(this.root, path));
  /** From the root, with `/`. */
  rel = (path: string) => { const r = relative(this.root, path); return r.startsWith("..") || isAbsolute(r) ? path : r.replaceAll("\\", "/"); };
  read = (path: string) => readText(this.at(path));
  files: Files = {
    read: this.read,
    resolve: (from, specifier) => this.rel(resolve(dirname(this.at(from)), specifier)),
  };
  /** How a file imports another. */
  specifier = (from: string, to: string) => { const r = relative(dirname(this.at(from)), this.at(to)).replaceAll("\\", "/"); return r.startsWith(".") ? r : `./${r}`; };
  diagram = (paths: Paths) => `${folder(paths.tables)}diagram.json`;
  places = (paths: Paths): Places => { try { return JSON.parse(this.read(this.diagram(paths)) ?? "{}"); } catch { return {}; } };
  migrations(paths: Paths) {
    try {
      return [...Deno.readDirSync(this.at(paths.migrations))].filter((e) => e.isFile && /^\d{4}-\d{2}-\d{2}--\d{3}.*\.(ts|mts|js|mjs)$/.test(e.name)).map((e) => ({ name: e.name.replace(/\.\w+$/, ""), file: `${paths.migrations}/${e.name}` })).sort((a, b) => a.name.localeCompare(b.name));
    } catch { return []; }
  }
  /** The files that one imports from the project, and itself. */
  graph(file: string, found = new Map<string, string>()): Map<string, string> {
    const text = found.has(file) ? undefined : this.read(file);
    if (text === undefined) return found;
    found.set(file, text);
    for (const [, specifier] of text.matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g)) this.graph(this.files.resolve(file, specifier), found);
    return found;
  }
  /** Changes when the code that a database needs does. */
  signature(paths: Paths) {
    const files = [...this.graph(paths.tables).keys(), ...this.graph(paths.app).keys(), ...this.migrations(paths).map((m) => m.file)];
    return [...new Set(files)].map((f) => { const s = exists(this.at(f)); return `${f}:${s?.mtime?.getTime()}:${s?.size}`; }).join("|");
  }
}
export const folder = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

/** The paths of `brisa.json`, or else what the code of the project says. */
export async function findPaths(place: Place): Promise<Paths> {
  let own: Partial<Paths> = {};
  const text = place.read("brisa.json");
  if (text) own = (await import("jsonc-parser")).parse(text)?.krv ?? {};
  const inside = (p: unknown): p is string => typeof p === "string" && !!p && !isAbsolute(p) && !p.split("/").includes("..");
  const { tables: t, migrations: m, app: a } = own;
  const found: Partial<Paths> = { ...(inside(t) && { tables: t }), ...(inside(m) && { migrations: m }), ...(inside(a) && { app: a }) };
  if (!found.tables || !found.app) {
    const defines: string[] = [], opens: string[] = [];
    for (const file of sources(place.root)) {
      if ((exists(file)?.size ?? 0) > 500_000) continue;
      const code = readText(file) ?? "";
      if (!code.includes("deno-krv")) continue;
      if (/\bdefineKRV\s*(<[^(]*>)?\(/.test(code)) defines.push(place.rel(file));
      if (/\bopenKRV\s*(<[^(]*>)?\(/.test(code)) opens.push(place.rel(file));
    }
    // The one nearest to the root, unless the usual one is there.
    const best = (all: string[], usual: string) => all.includes(usual) ? usual : all.sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b))[0];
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
/** `deno.json` with what deno-krv needs, or nothing when it is there. */
export async function denoConfig(place: Place): Promise<Record<string, string>> {
  const file = ["deno.json", "deno.jsonc"].find((f) => place.read(f) !== undefined) ?? "deno.json", text = place.read(file) ?? "{}\n";
  const { applyEdits, modify, parse } = await import("jsonc-parser"), now = parse(text) ?? {}, formattingOptions = { insertSpaces: true, tabSize: 2 };
  let next = text;
  if (!now.imports?.["@da/deno-krv"] && !now.importMap) next = applyEdits(next, modify(next, ["imports", "@da/deno-krv"], "jsr:@da/deno-krv@^1.5.3", { formattingOptions }));
  if (!now.unstable?.includes("kv")) next = applyEdits(next, now.unstable ? modify(next, ["unstable", now.unstable.length], "kv", { formattingOptions, isArrayInsertion: true }) : modify(next, ["unstable"], ["kv"], { formattingOptions }));
  return next === text ? {} : { [file]: next };
}
