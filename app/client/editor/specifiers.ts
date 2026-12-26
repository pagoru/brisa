/** Completion inside the quotes of an import: `deno.json` aliases, their folders, relative paths, `package.json` names, and what the type service adds (docs/import-paths.md). */
import { startCompletion, type CompletionContext, type CompletionSource } from "@codemirror/autocomplete";
import { type Entry, gitIgnoredIn, readDir, readFile, registryConfig } from "../backend";
import type { Option } from "./completion";
import type { Ending, PathsAnswer } from "../../core/types/pathTypes.ts";
import { setting } from "../settings/store";

/** The text of a specifier being typed, and where it sits in the document. */
export type Specifier = { from: number; to: number; typed: string };

const AFTER = /(?:\bfrom|\bimport|\b(?:require|import|resolve)\s*\()\s*$/;

/** The specifier the cursor is in: `from "…"`, `import "…"`, `import("…")`, `require("…")`, `import.meta.resolve("…")`. */
export function specifierAt(doc: string, pos: number): Specifier | null {
  let at = pos;
  while (at > 0 && doc[at - 1] !== "\n" && !`'"\``.includes(doc[at - 1])) at--;
  if (at === 0 || doc[at - 1] === "\n") return null;
  const quote = doc[at - 1];
  if (!AFTER.test(doc.slice(Math.max(0, at - 1 - 40), at - 1))) return null;
  let to = pos;
  while (to < doc.length && doc[to] !== quote && doc[to] !== "\n") to++;
  return { from: at, to, typed: doc.slice(at, pos) };
}

/** JSON with comments and trailing commas, as `deno.jsonc` allows. `null` when it is not an object. */
export function parseJsonc(text: string): Record<string, unknown> | null {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else out += c;
  }
  try {
    const value = JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

const dirname = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** `a/b/../c` as `a/c`; the root and a leading `..` stay. */
export function join(base: string, rel: string): string {
  const parts = base.split("/");
  for (const part of rel.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === ".." && parts.length > 1 && parts[parts.length - 1] !== "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/") || "/";
}

export type Row = { label: string; dir: boolean; detail: string };
type Inputs = {
  typed: string;
  /** The folder of the open file, and of the config. Absolute, with `/`. */
  fileDir: string;
  configDir: string;
  /** `imports` of the config (deno.json, an import map or package.json), and dependency names. */
  imports: Record<string, string>;
  dependencies: string[];
  list: (dir: string) => Promise<{ name: string; dir: boolean }[]>;
  /** What the type service adds: tsconfig paths, the subpaths of libraries, and how files are named. */
  more?: PathsAnswer;
};

/** What Deno and Node import: code and data. Other files are not offered. */
const IMPORTABLE = /\.(?:[mc]?[tj]sx?|json|jsonc|wasm|node)$/i;
const HIDDEN = new Set(["node_modules", ".git", ".brisa", ".idea"]);

/** The name a file has in an import: `a.ts`, `a.js` or `a`, as the project's config lets it be written. */
export function importName(file: string, ending: Ending): string {
  if (ending === "ts") return file;
  const compiled = file.replace(/(?:\.d)?\.([mc]?)tsx?$/, ".$1js");
  // Only `.js` can be left out: `.mjs` and `.cjs` are always written.
  return ending === "none" ? compiled.replace(/\.jsx?$/, "") : compiled;
}

async function folder(dir: string, prefix: string, list: Inputs["list"], ending: Ending): Promise<Row[]> {
  const entries = await list(dir).catch(() => []);
  return entries
    .filter((e) => !HIDDEN.has(e.name) && (prefix.startsWith(".") || !e.name.startsWith(".")))
    .filter((e) => e.dir || IMPORTABLE.test(e.name))
    .map((e) => {
      const label = e.dir ? `${e.name}/` : importName(e.name, ending);
      // A name without its extension shows the file it stands for.
      return { label, dir: e.dir, detail: e.dir ? "folder" : label === e.name ? "file" : e.name };
    })
    // `a.js` beside `a.d.ts` is one import.
    .filter((row, i, all) => all.findIndex((other) => other.label === row.label) === i);
}

/**
 * The rows for a typed specifier, and the length of the part they replace (what follows the last `/`).
 * Relative: the folder named so far. An alias: the keys that start with it, or, past a prefix key that maps to a folder,
 * what is in that folder.
 */
export async function specifierRows({ typed, fileDir, configDir, imports, dependencies, list, more }: Inputs): Promise<{ rows: Row[]; replace: number }> {
  const slash = typed.lastIndexOf("/") + 1;
  const head = typed.slice(0, slash);
  const tail = typed.slice(slash);
  const rows: Row[] = [];
  const ending = more?.ending ?? "ts";
  if (typed.startsWith("./") || typed.startsWith("../") || typed === "." || typed === "..") {
    if (typed === "." || typed === "..") {
      return { rows: [{ label: `${typed}/`, dir: true, detail: "folder" }], replace: typed.length };
    }
    rows.push(...await folder(join(fileDir, head), tail, list, ending));
    return { rows, replace: tail.length };
  }
  const seen = new Set<string>();
  const listed = new Set<string>();
  const add = (row: Row) => seen.has(row.label) || (seen.add(row.label), rows.push(row));
  for (const [key, value] of Object.entries(imports)) {
    // The patterns of a package.json (`#lib/*`) come from the type service, as the files they stand for.
    if (typeof value !== "string" || key.includes("*")) continue;
    if (key.endsWith("/") && typed.startsWith(key) && /^\.{0,2}\//.test(value) && !value.startsWith("/")) {
      // Inside a mapped folder: the rest of the typed path points below the value.
      const below = join(join(configDir, value), head.slice(key.length));
      listed.add(below);
      (await folder(below, tail, list, ending)).forEach(add);
    } else if (key.startsWith(typed) && key !== typed) {
      // The key itself, up to the next slash so a deeper alias is chosen in steps.
      const next = key.indexOf("/", slash);
      const cut = next < 0 || next === key.length - 1 ? key : key.slice(0, next + 1);
      add({ label: cut.slice(slash), dir: cut.endsWith("/"), detail: next < 0 || cut === key ? value : "" });
    }
  }
  for (const name of dependencies) {
    if (!name.startsWith(typed) || name === typed) continue;
    const next = name.indexOf("/", slash);
    add({ label: (next < 0 ? name : name.slice(0, next + 1)).slice(slash), dir: next >= 0 && next < name.length - 1, detail: "package" });
  }
  more?.rows.forEach(add);
  for (const dir of more?.folders ?? []) {
    const path = slashes(dir).replace(/\/$/, "");
    if (!listed.has(path)) (await folder(path, tail, list, ending)).forEach(add);
  }
  // Nothing typed: the way to local files is offered too.
  if (typed === "") {
    add({ label: "./", dir: true, detail: "folder" });
    add({ label: "../", dir: true, detail: "folder" });
  }
  return { rows, replace: tail.length };
}

const slashes = (path: string) => path.replace(/\\/g, "/");

/** Reads the config that governs the file: its `imports`, an `importMap` it names, and dependency names. */
export async function configImports(root: string, file: string): Promise<{ configDir: string; imports: Record<string, string>; dependencies: string[] } | null> {
  const config = await registryConfig(root, file).catch(() => null);
  if (!config) return null;
  const path = `${slashes(root)}/${config.path}`;
  const configDir = dirname(path);
  const json = parseJsonc(await readFile(path).catch(() => "")) ?? {};
  const imports: Record<string, string> = { ...(json.imports as Record<string, string> | undefined) };
  const dependencies = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap((k) => Object.keys((json[k] as object | undefined) ?? {}));
  if (typeof json.importMap === "string") {
    const map = parseJsonc(await readFile(join(configDir, json.importMap)).catch(() => ""));
    Object.assign(imports, map?.imports);
  }
  // A `package.json` beside a deno.json lists dependencies too.
  if (config.kind === "deno") {
    const other = parseJsonc(await readFile(`${configDir}/package.json`).catch(() => "")) ?? {};
    for (const k of ["dependencies", "devDependencies"]) dependencies.push(...Object.keys((other[k] as object | undefined) ?? {}));
  }
  return { configDir, imports, dependencies };
}

/** What is in a folder, without what git ignores unless the setting shows it. */
async function listed(dir: string): Promise<Pick<Entry, "name" | "dir">[]> {
  if (setting("editor.suggestIgnored")) return await readDir(dir);
  const [entries, ignored] = await Promise.all([readDir(dir), gitIgnoredIn(dir).catch(() => [])]);
  const hidden = new Set(ignored);
  return entries.filter((e) => !hidden.has(e.name));
}

type Options = {
  root: string;
  path: string;
  /** Asks the type service what else the typed path can go on with. */
  ask: (typed: string) => Promise<PathsAnswer | null>;
};

/** How long the popup waits for the type service, which may be starting: then it opens with what is known without it. */
const SERVICE_WAIT = 2000;
/** The same for a relative path, which needs only the ending from it. */
const RELATIVE_WAIT = 300;
const within = <T>(answer: Promise<T>, wait: number) => Promise.race([answer.catch(() => null), new Promise<null>((done) => setTimeout(() => done(null), wait))]);

/** Rows for what is typed inside an import's quotes. Typing opens it after a quote or a slash; Ctrl+Space anywhere. */
export function specifierSource({ root, path, ask }: Options): CompletionSource {
  /** How the last answer said files are named, for when the next one is late. */
  let ending: Ending = "ts";
  return async (context: CompletionContext) => {
    const row = context.state.doc.lineAt(context.pos);
    const found = specifierAt(row.text, context.pos - row.from);
    if (!found) return null;
    // Positions are in the document, not in the line.
    found.from += row.from;
    found.to += row.from;
    const [config, more] = await Promise.all([configImports(root, path), within(ask(found.typed), found.typed.startsWith(".") ? RELATIVE_WAIT : SERVICE_WAIT)]);
    if (more) ending = more.ending;
    if (context.aborted) return null;
    const { rows, replace } = await specifierRows({
      typed: found.typed,
      fileDir: dirname(slashes(path)),
      configDir: config?.configDir ?? slashes(root),
      imports: config?.imports ?? {},
      dependencies: config?.dependencies ?? [],
      list: listed,
      more: more ?? { ending, rows: [], folders: [] },
    });
    if (context.aborted || rows.length === 0) return null;
    const from = context.pos - replace;
    return {
      from,
      // The rest of the word up to the closing quote goes with the pick.
      to: found.to,
      options: rows.map((row, i): Option => ({
        label: row.label,
        kind: row.dir ? "module" : "alias",
        detail: row.detail ? `\u2002${row.detail}` : undefined,
        boost: -i,
        // A folder goes on: its contents are offered at once.
        apply: (view, _c, a, b) => {
          view.dispatch({ changes: { from: a, to: b, insert: row.label }, selection: { anchor: a + row.label.length }, userEvent: "input.complete" });
          if (row.dir) setTimeout(() => startCompletion(view));
        },
      })),
      filter: true,
    };
  };
}
