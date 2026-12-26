/** What an import path being typed can go on with, beyond relative paths: `paths` and `baseUrl` of a tsconfig, and what libraries expose (docs/import-paths.md). */
import ts from "typescript";
import { dirname, join, resolve } from "node:path";
import { readdirSync } from "node:fs";
import { isExternal, packageName, readText } from "./scopes.ts";
import type { Ending, PathRow, PathsAnswer } from "./pathTypes.ts";

/** Names that import something: a file, a folder, or a pattern with one `*`, each with where it leads. */
type Names = { name: string; targets: string[] }[];

const CODE = /\.[mc]?[tj]sx?$/;
const DECLARATION = /\.d\.[mc]?ts$/;

/** The rest of `name` after what is typed up to its last `/`, cut after the next one: long names are chosen in steps. */
function step(name: string, typed: string, detail: string): PathRow | undefined {
  if (!name.startsWith(typed) || name === typed) return;
  const from = typed.lastIndexOf("/") + 1;
  const slash = name.indexOf("/", from);
  if (slash < 0) return { label: name.slice(from), dir: false, detail };
  return { label: name.slice(from, slash + 1), dir: true, detail: slash === name.length - 1 ? detail : "" };
}

/** Rows of whole names, each once. One that is both a name and the start of others gives both rows. */
export function steps(names: { name: string; detail: string }[], typed: string): PathRow[] {
  const rows = new Map<string, PathRow>();
  for (const { name, detail } of names) {
    const row = step(name, typed, detail);
    if (row && !rows.has(row.label)) rows.set(row.label, row);
  }
  return [...rows.values()];
}

/** The `paths` and `baseUrl` of a tsconfig, of what it extends, and of the configs it only refers to (as Vite's template does). */
export function tsconfigNames(file: string, seen = new Set<string>()): Names {
  if (seen.has(file) || !ts.sys.fileExists(file)) return [];
  seen.add(file);
  const json = ts.readConfigFile(file, ts.sys.readFile).config ?? {};
  // Only the options are wanted: listing the project's files takes long.
  const host: ts.ParseConfigHost = { ...ts.sys, useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames, readDirectory: () => [] };
  const { options, projectReferences } = ts.parseJsonConfigFileContent(json, host, dirname(file), undefined, file);
  const base = options.baseUrl ?? (options.pathsBasePath as string | undefined) ?? dirname(file);
  const names: Names = Object.entries(options.paths ?? {}).map(([name, targets]) => ({ name, targets: targets.map((t) => resolve(base, t) + (t.endsWith("/") ? "/" : "")) }));
  if (options.baseUrl) names.push({ name: "*", targets: [join(options.baseUrl, "*")] });
  for (const { path } of projectReferences ?? []) names.push(...tsconfigNames(path.endsWith(".json") ? path : join(path, "tsconfig.json"), seen));
  return names;
}

/** The tsconfig that governs a file: the nearest at or above it, up to `root`. */
export function tsconfigOf(file: string, root: string): string | undefined {
  for (let dir = dirname(file); dir.length >= root.length; dir = dirname(dir)) {
    const found = join(dir, "tsconfig.json");
    if (ts.sys.fileExists(found)) return found;
    if (dir === dirname(dir)) return;
  }
}

/** What `names` offer for the typed path: rows, and the folders whose files go on with it. */
export function fromNames(names: Names, typed: string, root: string): Pick<PathsAnswer, "rows" | "folders"> {
  const folders = new Set<string>();
  const whole: { name: string; detail: string }[] = [];
  const head = typed.slice(0, typed.lastIndexOf("/") + 1);
  const shown = (path: string) => (path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path);
  for (const { name, targets } of names) {
    const star = name.indexOf("*");
    if (star < 0) {
      whole.push({ name, detail: shown(targets[0] ?? "") });
      continue;
    }
    const before = name.slice(0, star);
    const after = name.slice(star + 1);
    if (!head.startsWith(before)) {
      // Not there yet: the start of the name itself.
      if (before.startsWith(typed)) whole.push({ name: before, detail: shown((targets[0] ?? "").split("*")[0]) });
      if (!typed.startsWith(before)) continue;
    }
    for (const target of targets) {
      const [from, to, ...more] = target.split("*");
      if (to === undefined || more.length || !from.endsWith("/")) continue;
      if (!after && !to && /(^|\/)$/.test(before)) {
        if (head.startsWith(before)) folders.add(join(from, head.slice(before.length)));
        continue;
      }
      // `"@app/*": ["packages/*/src"]`: one name for each folder that has the rest.
      if (typed.slice(before.length).includes("/")) continue;
      for (const entry of entriesOf(from)) {
        const at = from + entry.name + to;
        if (ts.sys.fileExists(at) || ts.sys.directoryExists(at)) whole.push({ name: before + entry.name + after, detail: shown(at) });
      }
    }
  }
  return { rows: steps(whole, typed), folders: [...folders] };
}

function entriesOf(dir: string) {
  try {
    return readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/** The most files looked at below a folder for one pattern: a package can hold tens of thousands. */
const MOST_FILES = 20_000;

/** Files below a folder, by their paths from it. */
function filesBelow(dir: string): string[] {
  const found: string[] = [];
  const folders = [""];
  for (let at; (at = folders.pop()) !== undefined && found.length < MOST_FILES;) {
    for (const entry of entriesOf(join(dir, at))) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      if (entry.isDirectory()) folders.push(`${at}${entry.name}/`);
      else found.push(at + entry.name);
    }
  }
  return found.sort();
}

/** Every file that conditions (`import`, `types`, `default`…) can lead to. None: the name is kept private. */
function leaves(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value && typeof value === "object" ? Object.values(value).flatMap(leaves) : [];
}

/** The names of an `exports` or `imports` field of a package.json, with its patterns turned into the files that exist. */
export function exposed(field: Record<string, unknown>, dir: string): string[] {
  const names = new Set<string>();
  const hidden: RegExp[] = [];
  for (const [key, value] of Object.entries(field)) {
    const targets = leaves(value);
    const [before, after, ...more] = key.split("*");
    if (more.length) continue;
    if (!targets.length) {
      const quote = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      hidden.push(new RegExp(`^${quote(before)}${after === undefined ? "" : `.+${quote(after)}`}$`));
      continue;
    }
    if (after === undefined) {
      // An old way to expose a whole folder: a key that ends in `/`.
      if (!key.endsWith("/")) names.add(key);
      else for (const file of filesBelow(join(dir, targets[0]))) if (importable(file)) names.add(key + file);
      continue;
    }
    for (const target of new Set(targets)) {
      const [from, to] = target.split("*");
      if (to === undefined || !from.startsWith("./")) continue;
      const folder = from.slice(0, from.lastIndexOf("/") + 1);
      const start = from.slice(folder.length);
      for (const file of filesBelow(join(dir, folder))) {
        if (!file.startsWith(start) || !file.endsWith(to) || file.length <= start.length + to.length) continue;
        // Without an ending of its own the pattern also covers source maps, licenses and the like.
        if (!to && !importable(file)) continue;
        names.add(before + file.slice(start.length, file.length - to.length) + after);
      }
    }
  }
  return [...names].filter((name) => name !== "./package.json" && !hidden.some((rule) => rule.test(name)));
}

const importable = (file: string) => !DECLARATION.test(file) && (CODE.test(file) || /\.(json|css|wasm)$/.test(file));

function packageJson(dir: string): Record<string, unknown> | undefined {
  const text = readText(join(dir, "package.json"));
  if (!text) return;
  try {
    return JSON.parse(text);
  } catch {
    return;
  }
}

/** The rows below `name/` for a package in `dir`: what its `exports` name or, without that field, its files. */
export function packageRows(name: string, dir: string, typed: string): PathRow[] {
  const pkg = packageJson(dir);
  if (!pkg) return [];
  const { exports } = pkg;
  if (exports === undefined || exports === null) {
    const head = typed.slice(name.length + 1, typed.lastIndexOf("/") + 1);
    if (head.split("/").includes("..")) return [];
    return entriesOf(join(dir, head)).flatMap((entry): PathRow[] => {
      if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "package.json") return [];
      if (entry.isDirectory()) return [{ label: `${entry.name}/`, dir: true, detail: "" }];
      return importable(entry.name) ? [{ label: entry.name, dir: false, detail: name }] : [];
    });
  }
  // Only conditions, or one file: just the package itself.
  if (typeof exports !== "object" || !Object.keys(exports).some((key) => key.startsWith("."))) return [];
  return libraryRows(name, exposed(exports as Record<string, unknown>, dir), typed);
}

/** Rows for the subpaths (`./parse-args`) of a library. */
export const libraryRows = (name: string, subpaths: string[], typed: string): PathRow[] =>
  steps(subpaths.filter((key) => key.startsWith("./")).map((key) => ({ name: name + key.slice(1), detail: name })), typed);

/** The folder of an installed package, looked for as Node does: in each `node_modules` going up. */
export function installedAt(name: string, file: string): string | undefined {
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    const found = join(dir, "node_modules", name);
    if (ts.sys.fileExists(join(found, "package.json"))) return found;
    if (dir === dirname(dir)) return;
  }
}

/** The `#names` of the package.json that governs the file. */
export function ownRows(file: string, root: string, typed: string): PathRow[] {
  for (let dir = dirname(file); dir.length >= root.length; dir = dirname(dir)) {
    const pkg = packageJson(dir);
    if (pkg) return steps(exposed((pkg.imports as Record<string, unknown> | undefined) ?? {}, dir).map((name) => ({ name, detail: "package.json" })), typed);
    if (dir === dirname(dir)) break;
  }
  return [];
}

/** How a source file is named in an import under these options: `./a.ts`, `./a.js` or `./a`. */
export function endingOf(options: ts.CompilerOptions): Ending {
  if (options.allowImportingTsExtensions) return "ts";
  const { moduleResolution: how, module: kind } = options;
  // With no resolution of its own, a Node module kind asks for the ending too.
  const node = how === undefined ? kind !== undefined && kind >= ts.ModuleKind.Node16 && kind <= ts.ModuleKind.NodeNext : how === ts.ModuleResolutionKind.Node16 || how === ts.ModuleResolutionKind.NodeNext;
  return node ? "js" : "none";
}

/** Whether a config value is a library, and which part of the typed path names it. */
export function libraryOf(typed: string, imports: Record<string, string>): { name: string; spec?: string } | undefined {
  const key = Object.keys(imports).filter((k) => !k.endsWith("/") && typed.startsWith(`${k}/`)).sort((a, b) => b.length - a.length)[0];
  if (key) return isExternal(imports[key]) ? { name: key, spec: imports[key] } : undefined;
  const name = packageName(typed);
  return name.length < typed.length && /^(@[^/]+\/)?[^/@.#:][^/:]*$/.test(name) ? { name } : undefined;
}
