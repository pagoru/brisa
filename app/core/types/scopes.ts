/** Which type environment each file belongs to. Port of the scope rules in pagoru/ws_plugin. */
import ts from "typescript";
import { dirname, join, resolve } from "node:path";
import { existsSync, readdirSync, readFileSync } from "node:fs";

export type Env = "deno" | "web" | "universal";

export type Scope = {
  kind: "deno" | "web";
  dir: string;
  imports: Record<string, string>;
  importBase: string;
  compilerOptions: Record<string, unknown>;
  /** A package.json in the same folder. A Deno scope that has one holds both kinds of files. */
  packageDeps?: Set<string>;
  files: string[];
};

const SKIP = new Set([
  "node_modules", ".git", ".idea", ".brisa", ".deno-types", "vendor", ".yarn", ".vite", "dist", "build", "out",
  "coverage", "target",
]);
const SOURCE = /\.([mc]?[tj]s|[tj]sx)$/;
const EXTENSIONS = ["", ".ts", ".tsx", ".d.ts", ".js", ".mjs", "/mod.ts", "/index.ts", "/index.tsx", "/index.js"];

export const isRelative = (spec: string) => /^(\.\.?(\/|$)|\/)/.test(spec);
export const isExternal = (spec: string) => /^(jsr:|npm:|https?:\/\/)/.test(spec);
export const packageName = (spec: string) => spec.split("/").slice(0, spec.startsWith("@") ? 2 : 1).join("/");

export function readText(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** JSON with comments and trailing commas. */
function readJson(file: string): any {
  return existsSync(file) ? ts.parseConfigFileTextToJson(file, readText(file)).config : undefined;
}

export function existing(path: string): string | undefined {
  return EXTENSIONS.map((e) => path + e).find((p) => ts.sys.fileExists(p));
}

export function importsOf(source: string) {
  const info = ts.preProcessFile(source, true, true);
  return [...info.importedFiles, ...info.referencedFiles];
}

const usesDenoGlobal = (source: string) =>
  /(?<![\w.$])Deno\./.test(source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'`])\/\/.*$/gm, "$1"));

export class Project {
  scopes: Scope[] = [];
  /** Every source file, in a scope or not. */
  sources: string[] = [];
  /** Shared files that browser code imports and that are safe in both places. */
  universal = new Set<string>();
  private reasons = new Map<string, string | null>();

  constructor(readonly root: string, private overlay: (file: string) => string | undefined) {
    this.walk(root, undefined);
    this.findShared();
  }

  private source(file: string) {
    return this.overlay(file) ?? readText(file);
  }

  private walk(dir: string, owner: Scope | undefined) {
    const denoFile = ["deno.json", "deno.jsonc"].map((n) => join(dir, n)).find(existsSync);
    const deno = denoFile ? readJson(denoFile) : undefined;
    const pkg = readJson(join(dir, "package.json"));
    const base = {
      dir,
      files: [] as string[],
      packageDeps: pkg && new Set<string>(
        ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]
          .flatMap((k) => Object.keys(pkg[k] ?? {})),
      ),
    };
    // A config with only tasks is not a scope, unless it sits next to an entry file.
    const isDeno = deno && (Object.keys(deno.imports ?? {}).length > 0 || deno.importMap || deno.compilerOptions ||
      (!pkg && ["mod.ts", "main.ts"].some((f) => existsSync(join(dir, f)))));

    if (isDeno) {
      const mapFile = deno.importMap ? resolve(dir, deno.importMap) : undefined;
      owner = {
        ...base,
        kind: "deno",
        imports: { ...(mapFile ? readJson(mapFile)?.imports : {}), ...deno.imports },
        importBase: mapFile && !deno.imports ? dirname(mapFile) : dir,
        compilerOptions: deno.compilerOptions ?? {},
      };
      this.scopes.push(owner);
    } else if (pkg && existsSync(join(dir, "tsconfig.json"))) {
      owner = { ...base, kind: "web", imports: {}, importBase: dir, compilerOptions: {} };
      this.scopes.push(owner);
    }

    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) this.walk(path, owner);
      } else if (SOURCE.test(entry.name)) {
        this.sources.push(path);
        owner?.files.push(path);
      }
    }
  }

  scopeOf(file: string): Scope | undefined {
    return this.scopes
      .filter((s) => file.startsWith(s.dir + "/"))
      .sort((a, b) => b.dir.length - a.dir.length)[0];
  }

  /** The nearest deno scope above a file, even when a closer web (package.json) scope owns the file. */
  denoScopeOf(file: string): Scope | undefined {
    return this.scopes
      .filter((s) => s.kind === "deno" && file.startsWith(s.dir + "/"))
      .sort((a, b) => b.dir.length - a.dir.length)[0];
  }

  /** Deno import map rules: exact keys, `prefix/` keys, and `jsr:`/`npm:` keys covering `key/subpath`. */
  mapImport(scope: Scope, spec: string): string | undefined {
    const map = scope.imports;
    const target = (value: string) =>
      isExternal(value) || value.startsWith("node:") ? value : resolve(scope.importBase, value);
    if (map[spec]) return target(map[spec]);
    const prefix = Object.keys(map)
      .filter((k) => k.endsWith("/") && spec.startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    if (prefix) return target(map[prefix] + spec.slice(prefix.length));
    for (const [key, value] of Object.entries(map)) {
      if (spec.startsWith(key + "/") && /^(jsr|npm):/.test(value)) return value + spec.slice(key.length);
    }
  }

  /**
   * The import-map name for a file: `@shared/utils/a.ts` for `../../../shared/src/utils/a.ts`, by the longest
   * `prefix/` key whose folder holds it, or an exact key that names the file. `undefined` if none does.
   */
  aliasFor(scope: Scope, target: string): string | undefined {
    let best: { key: string; rest: string } | undefined;
    for (const [key, value] of Object.entries(scope.imports)) {
      if (typeof value !== "string" || isExternal(value) || value.startsWith("node:")) continue;
      const at = resolve(scope.importBase, value);
      if (!key.endsWith("/")) {
        if (at === target) return key;
        continue;
      }
      const folder = at.endsWith("/") ? at : `${at}/`;
      if (target.startsWith(folder) && (!best || key.length > best.key.length)) best = { key, rest: target.slice(folder.length) };
    }
    return best && best.key + best.rest;
  }

  private localTarget(from: string, spec: string): string | undefined {
    if (isRelative(spec)) return existing(resolve(dirname(from), spec));
    const scope = this.scopeOf(from);
    const mapped = scope && this.mapImport(scope, spec);
    if (mapped?.startsWith("/")) return existing(mapped);
  }

  /** Why a file can only run on Deno, or null if it is portable. */
  denoReason(file: string, stack = new Set<string>()): string | null {
    const known = this.reasons.get(file);
    if (known !== undefined) return known;
    if (stack.has(file)) return null;
    stack.add(file);
    const source = this.source(file);
    const scope = this.scopeOf(file);
    let reason: string | null = usesDenoGlobal(source) ? "uses Deno APIs" : null;
    for (const { fileName: spec } of reason ? [] : importsOf(source)) {
      const mapped = (scope && this.mapImport(scope, spec)) ?? spec;
      const local = this.localTarget(file, spec);
      if (isExternal(mapped)) reason = `imports "${spec}" (${mapped})`;
      else if (local) {
        const inner = this.denoReason(local, stack);
        if (inner) reason = `imports "${spec}", which ${inner}`;
      }
      if (reason) break;
    }
    stack.delete(file);
    this.reasons.set(file, reason);
    return reason;
  }

  envOf(file: string): Env {
    const scope = this.scopeOf(file);
    if (!scope) return "deno";
    if (scope.kind === "web") return "web";
    const jsx = /\.[tj]sx$/.test(file);
    if (scope.packageDeps) return jsx || !this.denoReason(file) ? "web" : "deno";
    return this.universal.has(file) || (jsx && !this.denoReason(file)) ? "universal" : "deno";
  }

  private findShared() {
    const queue: string[] = [];
    const share = (file: string | undefined) => {
      const scope = file ? this.scopeOf(file) : undefined;
      if (!file || scope?.kind !== "deno" || scope.packageDeps || this.universal.has(file)) return;
      if (this.denoReason(file)) return;
      this.universal.add(file);
      queue.push(file);
    };
    for (const scope of this.scopes) {
      for (const file of scope.files) {
        if (scope.kind !== "web") continue;
        for (const i of importsOf(this.source(file))) share(this.localTarget(file, i.fileName));
      }
    }
    for (let file; (file = queue.pop());) {
      for (const i of importsOf(this.source(file))) share(this.localTarget(file, i.fileName));
    }
  }
}
