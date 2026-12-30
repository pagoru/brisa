/**
 * Brisa's TypeScript service: one process per project, JSON lines over stdin/stdout.
 * Every file is checked with the environment its scope gives it. Nothing in the project is rewritten.
 */
import ts from "typescript";
import { dirname, join, resolve } from "node:path";
import { statSync } from "node:fs";
import { createHash } from "node:crypto";
import { type Env, existing, importsOf, isExternal, isRelative, packageName, Project, type Scope } from "./scopes.ts";
import { Remote } from "./remote.ts";
import { deprecated } from "./deprecated.ts";
import { colors } from "./colors.ts";
import { diagnose, type Problem } from "./problems.ts";
import { checkable, Ignored } from "./ignored.ts";
import { AMBIENT, AMBIENT_NAME, assetAt, assetFile, hasViteTypes } from "./assets.ts";
import { isDeclaration, renamePlan, usages } from "./usages.ts";
import { CHECKS, RequestQueue } from "./queue.ts";
import * as interrupt from "./interrupt.ts";
import { Overlays } from "./overlays.ts";
import { Classes } from "./classes.ts";
import type { NameAnswer, NameQuery } from "./classText.ts";
import { ClassUses } from "./classUses.ts";
import { UsageCache } from "./usageCache.ts";
import { isEntry, unusedExports } from "./unusedExports.ts";
import { Duplicates } from "./duplicates.ts";
import { IMPORTS } from "./importPrefs.ts";
import { copiedName, pasteEdit } from "./pasteImport.ts";
import { untypedEdit, untypedImports } from "./untyped.ts";
import type { Copied } from "./pasteTypes.ts";
import { endingOf, fromNames, installedAt, libraryOf, libraryRows, ownRows, packageRows, tsconfigNames, tsconfigOf } from "./importPaths.ts";
import type { PathsAnswer } from "./pathTypes.ts";
import { shortPath } from "./shortPath.ts";

const root = Deno.args[0];
const overlays = new Overlays();
const remote = new Remote(join(root, ".brisa/types"));
const ignored = new Ignored(root);
const classes = new Classes(root, (file) => overlays.get(file)?.text, ignored);
const classUses = new ClassUses(root);
const registry = ts.createDocumentRegistry();
const usageCache = new UsageCache();
const duplicates = new Duplicates();
const services = new Map<string, { service: ts.LanguageService; open: Set<string>; latest: { file: string; extra?: string } }>();
const hosts = new WeakMap<ts.LanguageService, ts.LanguageServiceHost>();
let denoTypes: string | undefined;
let project = scan();
let current = signature();

/** Everything outside the sources that decides how files are checked. */
function signature() {
  return JSON.stringify(
    project.scopes.map(({ files: _, packageDeps, ...scope }) => {
      const tsconfig = join(scope.dir, "tsconfig.json");
      return [scope, [...(packageDeps ?? [])], ts.sys.getModifiedTime!(tsconfig)?.getTime()];
    }),
  );
}

/**
 * What decides how every file is checked, apart from the files themselves: the TypeScript version, the
 * tsconfig and Deno config of each scope, and the package.json and lock files. The client keeps cached
 * problems only while this stays the same.
 */
function fingerprint() {
  const hash = createHash("sha1").update(ts.version).update("floating-1,try-1").update(current);
  const dirs = new Set([root, ...project.scopes.map((scope) => scope.dir)]);
  for (const dir of dirs) {
    for (const name of ["tsconfig.json", "deno.json", "deno.jsonc", "package.json"]) hash.update(ts.sys.readFile(join(dir, name)) ?? "-");
    for (const name of ["package-lock.json", "deno.lock", "yarn.lock", "pnpm-lock.yaml", "bun.lock"]) {
      hash.update(String(ts.sys.getModifiedTime!(join(dir, name))?.getTime() ?? "-"));
    }
  }
  return hash.digest("hex");
}

/** Modified time and size of a file: changes whenever its contents do. */
function stamp(file: string) {
  try {
    const { mtimeMs, size } = statSync(file);
    return `${Math.round(mtimeMs)}:${size}`;
  } catch {
    return "";
  }
}

/** The compiler options a file is checked with. */
const optionsCache = new Map<string, ts.CompilerOptions>();
function optionsOf(path: string): ts.CompilerOptions {
  const env = project.envOf(path);
  const scope = project.scopeOf(path);
  const key = `${env}|${scope?.dir}`;
  let options = optionsCache.get(key);
  if (!options) optionsCache.set(key, (options = configFor(env, scope).options));
  return options;
}

/** The project files a file imports, which its problems depend on. */
function depsOf(path: string): string[] {
  const options = optionsOf(path);
  const found = new Set<string>();
  for (const { fileName: spec } of importsOf(overlays.get(path)?.text ?? ts.sys.readFile(path) ?? "")) {
    const file = resolveImport(spec, path, options)?.resolvedFileName;
    if (file && file !== path && inProject(file)) found.add(file);
  }
  return [...found];
}

function scan() {
  return new Project(root, (file) => overlays.get(file)?.text);
}

/** The built-in style and asset declarations, unless the project has Vite's own. */
function ambientFor(options: ts.CompilerOptions, roots: string[]) {
  return hasViteTypes(options, roots, (f) => ts.sys.readFile(f)) ? [] : [join(root, ".brisa", AMBIENT_NAME)];
}

function configFor(
  env: Env,
  scope: Scope | undefined,
): { options: ts.CompilerOptions; roots: string[]; ambient?: string[] } {
  const base: ts.CompilerOptions = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    allowJs: true,
    noEmit: true,
    skipLibCheck: true,
    strict: true,
    isolatedModules: true,
    jsx: ts.JsxEmit.ReactJSX,
    lib: ["lib.esnext.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts", "lib.dom.asynciterable.d.ts"],
    types: [],
  };
  const tsconfig = scope && join(scope.dir, "tsconfig.json");
  if (env === "web" && tsconfig && ts.sys.fileExists(tsconfig)) {
    const json = ts.readConfigFile(tsconfig, ts.sys.readFile).config ?? {};
    const parsed = ts.parseJsonConfigFileContent(json, ts.sys, scope.dir, undefined, tsconfig);
    const roots = parsed.fileNames.filter((f) => f.endsWith(".d.ts"));
    return { options: parsed.options, roots, ambient: ambientFor(parsed.options, roots) };
  }

  const user = ts.convertCompilerOptionsFromJson(
    { ...scope?.compilerOptions, lib: undefined, types: undefined },
    scope?.dir ?? root,
  ).options;
  const options = { ...base, ...user };
  if (env !== "deno") return { options, roots: [], ambient: ambientFor(options, []) };

  denoTypes ??= remote.denoTypes();
  // Deno runs `node:` modules, so their types are always available.
  const node = remote.find("npm:@types/node");
  const roots = node && "npm" in node ? [denoTypes, join(node.npm, "index.d.ts")] : [denoTypes];
  return { options, roots };
}

/**
 * Remembers what module resolution found, per set of options. Without it every program update (each file that is
 * opened) looked at the disk again for every import of every file: a second or more of stat calls. A scan forgets it.
 */
const resolutions = new Map<ts.CompilerOptions, ts.ModuleResolutionCache>();
function resolutionCache(options: ts.CompilerOptions) {
  let cache = resolutions.get(options);
  if (!cache) resolutions.set(options, cache = ts.createModuleResolutionCache(root, (f) => f, options));
  return cache;
}

/** Module resolution: import maps and remote modules for Deno code, node_modules for the rest. */
function resolveImport(spec: string, from: string, options: ts.CompilerOptions): ts.ResolvedModuleFull | undefined {
  const standard = (name: string) => ts.resolveModuleName(name, from, options, ts.sys, resolutionCache(options)).resolvedModule;
  if (isRelative(spec)) return standard(spec);

  const scope = project.scopeOf(from);
  const mapped = (scope?.kind === "deno" && project.mapImport(scope, spec)) || spec;
  if (mapped.startsWith("/")) {
    const file = existing(mapped);
    return file ? standard(file) : undefined;
  }
  if (isExternal(mapped)) {
    const found = remote.find(mapped);
    if (!found) return;
    if ("file" in found) {
      return { resolvedFileName: found.file, extension: (/(\.d)?\.[mc]?[tj]sx?$/.exec(found.file)?.[0] ?? ".ts") as ts.Extension };
    }
    return standard(join(found.npm, found.sub));
  }
  const normal = standard(spec);
  if (normal || spec.startsWith("node:")) return normal;

  // Dependencies of cached npm packages, and packages that shared code takes from the apps using it.
  const cached = remote.npm.get(packageName(spec));
  if (cached) return standard(join(cached, spec.slice(packageName(spec).length)));
  for (const web of project.scopes.filter((s) => s.packageDeps?.has(packageName(spec)))) {
    const found = ts.resolveModuleName(spec, join(web.dir, "_.ts"), options, ts.sys, resolutionCache(options)).resolvedModule;
    if (found) return found;
  }
}

/** Names the nearest package.json above the file lists. */
function declaredBy(file: string): Set<string> {
  const names = new Set<string>();
  for (let dir = dirname(file); dir.length >= root.length; dir = dirname(dir)) {
    const text = ts.sys.readFile(join(dir, "package.json"));
    if (text !== undefined) {
      try {
        const pkg = JSON.parse(text);
        for (const key of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
          for (const name of Object.keys(pkg[key] ?? {})) names.add(name);
        }
      } catch { /* A broken package.json lists nothing. */ }
      break;
    }
    if (dir === root) break;
  }
  return names;
}

/** The libraries that a file can import, by the config of its scope and the nearest package.json. */
function libraryNames(scope: Scope | undefined, file: string) {
  const names = new Set<string>([...(scope?.packageDeps ?? []), ...declaredBy(file)]);
  for (const spec of Object.keys(scope?.imports ?? {})) if (!spec.endsWith("/")) names.add(spec);
  return names;
}

/** The entry files of the libraries a file can import, so their exports can be offered as imports. */
const libraryRoots = new Map<string, string[]>();
function libraries(scope: Scope | undefined, options: ts.CompilerOptions, file: string): string[] {
  const dir = dirname(file);
  const key = `${scope?.dir}|${dir}|${current}`;
  let found = libraryRoots.get(key);
  if (!found) {
    found = [...new Set([...libraryNames(scope, file)].flatMap((name) => {
      if (name.startsWith("@types/") || name.startsWith("node:")) return [];
      const entry = resolveImport(name, join(dir, "_.ts"), options)?.resolvedFileName;
      return entry && /\.(d\.)?[mc]?[tj]sx?$/.test(entry) ? [entry] : [];
    }))];
    libraryRoots.set(key, found);
  }
  return found;
}

/**
 * The source files of the project that share the file's environment, so the names they export can be offered
 * as imports. Remembered until the next scan, which is when files come and go.
 */
const projectRoots = new Map<string, string[]>();
/** Whether names of ignored files are offered too, as the last completion asked. */
let offerIgnored = false;
function projectFiles(env: Env, scope: Scope | undefined): string[] {
  const key = `${env}|${scope?.dir ?? ""}|${offerIgnored}`;
  let found = projectRoots.get(key);
  if (!found) {
    // Sources outside the scope count too: shared code that tsconfig paths point to lives there.
    found = project.sources.filter((f) => inProject(f) && !/\.d\.[mc]?ts$/.test(f) && project.envOf(f) === env && (offerIgnored || !ignored.has(f)));
    projectRoots.set(key, found);
  }
  return found;
}

/**
 * Every call of a language service asks for the version of each file of its program, which can be
 * thousands of declaration files. A stat each time is what made hover and completion slow in big
 * projects, so a version is kept for a moment. A `refresh` forgets them.
 */
const VERSION_FOR = 1500;
const versions = new Map<string, { at: number; version: string }>();
const LIBRARY = /[\\/](node_modules|\.brisa[\\/]types|typescript[\\/]lib)[\\/]/;
function diskVersion(file: string) {
  const now = Date.now();
  const known = versions.get(file);
  // Installed packages and the type cache change only with an install, which sends a `refresh` (it forgets these).
  if (known && (now - known.at < VERSION_FOR || LIBRARY.test(file))) return known.version;
  let version: string;
  try {
    version = String(statSync(file).mtimeMs);
  } catch {
    version = "0";
  }
  versions.set(file, { at: now, version });
  return version;
}

/**
 * `wide` services hold every file of their kind, to find who uses a symbol; the others only what is open.
 * `extra` is one more file for this request, of any kind: the one a pasted name comes from.
 */
function serviceFor(file: string, wide = false, libs = false, extra?: string) {
  const env = project.envOf(file);
  const scope = project.scopeOf(file);
  const key = `${wide ? "wide:" : libs ? "libs:" : ""}${env}:${scope?.dir ?? ""}`;
  let entry = services.get(key);
  if (!entry) {
    const { options, roots, ambient = [] } = configFor(env, scope);
    const open = new Set<string>();
    // The file asking, which decides what libraries it can import.
    const latest: { file: string; extra?: string } = { file };
    const host: ts.LanguageServiceHost = {
      getCompilationSettings: () => options,
      getScriptFileNames: () => [...roots, ...ambient, ...(libs ? [...libraries(scope, options, latest.file), ...projectFiles(env, scope)] : []), ...open, ...(latest.extra ? [latest.extra] : [])],
      getScriptVersion: (f) => {
        if (ambient.includes(f)) return "1";
        const overlay = overlays.get(f);
        if (overlay) return `o${overlay.version}`;
        return diskVersion(f);
      },
      getScriptSnapshot: (f) => {
        if (ambient.includes(f)) return ts.ScriptSnapshot.fromString(AMBIENT);
        const text = overlays.get(f)?.text ?? ts.sys.readFile(f);
        return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
      },
      getCancellationToken: () => ({ isCancellationRequested: interrupt.wanted }),
      getCurrentDirectory: () => scope?.dir ?? root,
      getDefaultLibFileName: ts.getDefaultLibFilePath,
      fileExists: (f) => ambient.includes(f) || overlays.has(f) || ts.sys.fileExists(f),
      readFile: ts.sys.readFile,
      readDirectory: ts.sys.readDirectory,
      directoryExists: ts.sys.directoryExists,
      getDirectories: ts.sys.getDirectories,
      resolveModuleNameLiterals: (literals, from) =>
        literals.map((literal) => ({ resolvedModule: resolveImport(literal.text, from, options) })),
    };
    entry = { service: ts.createLanguageService(host, registry), open, latest };
    hosts.set(entry.service, host);
    services.set(key, entry);
  }
  entry.open.add(file);
  entry.latest.file = file;
  entry.latest.extra = extra;
  return entry.service;
}

/** One service per environment, together covering every source file of the project. */
function everyService() {
  // Filled again each time, so deleted and moved files drop out.
  for (const [key, { open }] of services) if (key.startsWith("wide:")) open.clear();
  return [...new Set(project.sources.map((file) => serviceFor(file, true)))];
}

/** Drops remembered usages that changed files can alter; run before every answer from the cache. */
function syncUsages() {
  const stamps = new Map(project.sources.filter(inProject).map((f) => [f, overlays.has(f) ? `o${overlays.get(f)!.version}` : stamp(f)]));
  usageCache.update(stamps, (f) => overlays.get(f)?.text ?? ts.sys.readFile(f));
}

const inProject = (file: string) => file.startsWith(`${root}/`) && !/\/(node_modules|\.brisa)\//.test(file);

/** Imports that type check but would break at runtime. */
function crossRuntime(file: string) {
  if (project.envOf(file) === "deno") return [];
  const source = overlays.get(file)?.text ?? "";
  return importsOf(source).flatMap(({ fileName: spec, pos }) => {
    if (!isRelative(spec)) return [];
    const target = existing(resolve(dirname(file), spec));
    const reason = target && project.scopeOf(target)?.kind === "deno" && project.denoReason(target);
    return reason
      ? [{ from: pos, to: pos + spec.length + 2, error: true, message: `Browser code imports a Deno-only module: it ${reason}` }]
      : [];
  });
}

/** The comment at the top of a file that documents the whole module. */
function moduleDocs(file: string) {
  const text = overlays.get(file)?.text ?? ts.sys.readFile(file) ?? "";
  const first = ts.getLeadingCommentRanges(text, 0)?.find((c) => text.startsWith("/**", c.pos));
  if (!first) return "";
  const comment = text.slice(first.pos + 3, first.end - 2);
  // Without a tag, only a comment followed by a blank line belongs to the file and not to the next declaration.
  if (!/@(module|fileoverview)\b/.test(comment) && !/^\r?\n\r?\n/.test(text.slice(first.end))) return "";
  return comment.replace(/^[ \t]*\*[ \t]?/gm, "").replace(/@(module|fileoverview)\b/g, "").trim();
}

/** TypeScript's own coloring of a signature, cut down to the text that is shown. */
function colored(parts: ts.SymbolDisplayPart[], code: string): [string, string][] | undefined {
  const start = ts.displayPartsToString(parts).indexOf(code);
  if (start < 0) return;
  let at = -start;
  return parts.flatMap(({ text, kind }): [string, string][] => {
    const shown = text.slice(Math.max(0, -at), Math.max(0, code.length - at));
    at += text.length;
    return shown ? [[shown, kind]] : [];
  });
}

function hover(service: ts.LanguageService, path: string, offset: number) {
  const info = service.getQuickInfoAtPosition(path, offset);
  if (!info) return null;
  let code = ts.displayPartsToString(info.displayParts).replace(/^\(alias\) /, "").replace(/\nimport [^\n]*$/, "");
  let docs = ts.displayPartsToString(info.documentation);

  // An import path or a namespace import stands for a whole file: show that file's own docs.
  const namespace = /^import (\w+)$/.exec(code)?.[1];
  const from = namespace && new RegExp(`\\*\\s+as\\s+${namespace}\\s+from\\s+["']`).exec(overlays.get(path)?.text ?? "");
  const target = service.getDefinitionAtPosition(path, from ? from.index + from[0].length : offset)?.[0];
  if (target && (from || code.startsWith('module "'))) {
    code = `module ${shortPath(root, target.fileName)}`;
    docs ||= moduleDocs(target.fileName);
  }
  return {
    from: info.textSpan.start,
    to: info.textSpan.start + info.textSpan.length,
    code,
    parts: colored(info.displayParts ?? [], code),
    docs,
    tags: info.tags?.map((tag) => ({ name: tag.name, text: ts.displayPartsToString(tag.text) })),
  };
}

/** The overloads of the call around the offset, split so the editor can mark the parameter being typed. */
function signatureHelp(service: ts.LanguageService, path: string, offset: number) {
  const help = service.getSignatureHelpItems(path, offset, {});
  if (!help) return null;
  const text = (parts: ts.SymbolDisplayPart[]) => parts.map((p): [string, string] => [p.text, p.kind]);
  return {
    from: help.applicableSpan.start,
    selected: help.selectedItemIndex,
    argument: help.argumentIndex,
    items: help.items.map((item) => ({
      prefix: text(item.prefixDisplayParts),
      separator: ts.displayPartsToString(item.separatorDisplayParts),
      suffix: text(item.suffixDisplayParts),
      params: item.parameters.map((p) => ({ parts: text(p.displayParts), docs: ts.displayPartsToString(p.documentation) })),
      docs: ts.displayPartsToString(item.documentation),
    })),
  };
}


function importDetails(path: string, offset: number, name: string, source: string) {
  const service = serviceFor(path, false, true);
  const entry = service.getCompletionsAtPosition(path, offset, IMPORTS)?.entries
    .find((e) => e.name === name && e.source === source);
  return service.getCompletionEntryDetails(path, offset, name, {}, source, IMPORTS, entry?.data);
}

/** A path that climbs out of the folder is written with the import map's name for it, if the config has one. */
function aliasedFor(path: string) {
  const scope = project.denoScopeOf(path);
  return (insert: string) =>
    insert.replace(/(["'])(\.\.\/[^"'\n]*)\1/, (all, quote: string, spec: string) => {
      const alias = scope ? project.aliasFor(scope, resolve(dirname(path), spec)) : undefined;
      return alias ? `${quote}${alias}${quote}` : all;
    });
}

/** What the import path `typed` in a file can go on with, besides the relative paths and config names the editor knows. */
function importPaths(path: string, typed: string): PathsAnswer {
  const ending = endingOf(optionsOf(path));
  if (isRelative(typed) || typed === "." || typed === "..") return { ending, rows: [], folders: [] };
  if (typed.startsWith("#")) return { ending, rows: ownRows(path, root, typed), folders: [] };
  const scope = project.scopeOf(path);
  const imports = scope?.imports ?? {};
  // Code that only Deno runs does not follow a tsconfig.
  const tsconfig = scope?.kind === "deno" && project.envOf(path) !== "web" ? undefined : tsconfigOf(path, root);
  const { rows, folders } = fromNames(tsconfig ? tsconfigNames(tsconfig) : [], typed, root);
  const library = libraryOf(typed, imports);
  if (library) {
    const { name, spec } = library;
    if (spec?.startsWith("jsr:")) rows.push(...libraryRows(name, remote.jsrExports(spec), typed));
    else {
      const found = spec ? remote.find(spec) : undefined;
      const dir = found ? ("npm" in found && !found.sub ? found.npm : undefined) : installedAt(name, path);
      if (dir) rows.push(...packageRows(name, dir, typed));
    }
  }
  return { ending, rows, folders };
}

/** The import that a copied name needs in the file where it was pasted, up to `offset`. */
function pasteImport(path: string, offset: number, copied: Copied) {
  // Its file may be ignored, or for another environment, and is wanted all the same.
  const service = serviceFor(path, false, true, inProject(copied.file) ? copied.file : undefined);
  const options = service.getProgram()!.getCompilerOptions();
  const scope = project.scopeOf(path);
  const resolved = (spec: string) => resolveImport(spec, path, options)?.resolvedFileName;
  return pasteEdit(service, path, offset, copied, {
    resolve: resolved,
    // `@types/react` holds the types of `react`, and `@types/a__b` those of `@a/b`.
    libraries: () => [...new Set([...libraryNames(scope, path)].map((name) => name.replace(/^@types\/(?:(.+)__)?/, (_, owner) => owner ? `@${owner}/` : "")))].flatMap((spec) => {
      const file = resolved(spec);
      return file ? [{ spec, file }] : [];
    }),
    inProject,
    host: hosts.get(service)!,
    aliased: aliasedFor(path),
  });
}

/**
 * The text changes that import `name` from `source`. A name from a module the file already imports joins
 * that import. A new import goes on a line of its own after the last one, in the file's own quote style.
 */
function importEdit(path: string, offset: number, name: string, source = "") {
  const action = importDetails(path, offset, name, source)?.codeActions?.[0];
  const text = overlays.get(path)?.text ?? "";
  const found = action?.changes.find((c) => c.fileName === path)?.textChanges;
  if (!found) return untypedEdit(path, text, name, source);
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.ESNext);
  const last = file.statements.filter(ts.isImportDeclaration).at(-1);
  const aliased = aliasedFor(path);
  return found.map(({ span, newText }) => {
    newText = aliased(newText);
    const fresh = span.length === 0 && /^\s*import\b/.test(newText);
    if (!fresh || !last) return { from: span.start, to: span.start + span.length, insert: newText };
    return { from: last.end, to: last.end, insert: `\n${newText.trim()}` };
  });
}

/** The parameter names and the type of a completion, short enough for its row. */
function summary(service: ts.LanguageService, path: string, offset: number, name: string) {
  const details = service.getCompletionEntryDetails(path, offset, name, {}, undefined, {}, undefined);
  const parts = details?.displayParts ?? [];
  const text = ts.displayPartsToString(parts).replace(/^\([\w ]+\) /, "").replace(/\s+/g, " ");
  const call = parts.some((p) => p.kind === "punctuation" && p.text === "(")
    && /\((.*)\)(?:: | => )([^)]*)$/.exec(text);
  // Only its own parameters, not those of a callback among them.
  let depth = 0;
  const names = parts.flatMap((p) => {
    if (p.text === "(") depth++;
    if (p.text === ")") depth--;
    return depth === 1 && p.kind === "parameterName" ? [p.text] : [];
  });
  const params = call ? `(${names.join(", ")})` : "";
  const type = call ? call[2] : /^[^:=]+(?:: | = )(.*)$/.exec(text)?.[1] ?? "";
  return { params, type: type.length > 40 ? `${type.slice(0, 39)}…` : type };
}

/** Rows that get their type, the ones in sight first. The rest show a name only. */
const DETAILED = 40;
/** How long one completion may spend on those types. */
const DETAIL_BUDGET_MS = 40;

type Request = {
  id: number;
  method: string;
  path: string;
  content?: string;
  offset?: number;
  name?: string;
  /** The background check, or completion, also takes files that git ignores. */
  includeIgnored?: boolean;
  /** Stylesheet to read a class's rules from, and the class list the editor already holds. */
  sheet?: string;
  known?: string;
  /** The module an auto-import completion takes its name from, and whether to offer such names at all. */
  source?: string;
  imports?: boolean;
  /** The copied name to import, as `copiedName` answered. */
  copied?: Copied;
  /** Text of every open editor, so unsaved changes count. */
  buffers?: Record<string, string>;
  /** The class or id whose rules or uses to find. */
  names?: NameQuery;
  /** Older asks for the same check that this answer serves too. */
  also?: number[];
};

/**
 * Exports of a file that nothing uses. Asked of the background service, so the editor never waits for it: the
 * unsaved text comes with the request and is dropped after it, as no `close` follows there.
 */
function unused(path: string, buffers: Record<string, string>) {
  if (!inProject(path) || isEntry(root, path, ts.sys.readFile)) return [];
  // Code of these frameworks imports from files TypeScript does not read, so it cannot say what is unused.
  if ([...(project.scopeOf(path)?.packageDeps ?? [])].some((name) => /^(vue|svelte|astro)$/.test(name))) return [];
  const unsavedFiles = Object.entries(buffers).filter(([file, text]) => ts.sys.readFile(file) !== text);
  for (const [file, text] of unsavedFiles) overlays.write(file, text);
  try {
    syncUsages();
    return unusedExports(serviceFor(path, true), everyService(), path, inProject, usageCache);
  } finally {
    for (const [file] of unsavedFiles) overlays.delete(file);
  }
}

/** Code of a file that is written elsewhere in the project too. Asked of the background service, like `unused`. */
function duplicated(path: string, buffers: Record<string, string>) {
  const searched = (file: string) => inProject(file) && !/\.d\.[mc]?ts$/.test(file) && !ignored.has(file);
  if (!searched(path)) return [];
  const stamps = new Map(project.sources.filter(searched).map((f) => [f, stamp(f)]));
  for (const [file, text] of Object.entries(buffers)) if (searched(file)) stamps.set(file, `buffer:${createHash("sha1").update(text).digest("hex")}`);
  return duplicates.find(path, stamps, (f) => buffers[f] ?? ts.sys.readFile(f), (f) => f.slice(root.length + 1));
}

/** Programs still to build for `index`. */
let indexing: ts.LanguageService[] | undefined;
/** Returned by a request that has more steps: it goes back in the queue, behind the editing ones. */
const MORE = Symbol("more");

async function findNames(id: number, path: string, query: NameQuery, buffers: Record<string, string>): Promise<NameAnswer | typeof MORE> {
  const spots = await classUses.find(id, query, buffers);
  if (!spots) return MORE;
  if (spots.length || query.wanted === "uses" || query.kind === "id") return { spots };
  return { spots, tailwind: !!(await classes.css(path, query.name)) };
}

/** Reads the project's scopes and configs again; services are rebuilt only when the setup changed. */
function rescan() {
  versions.clear();
  resolutions.clear();
  project = scan();
  classes.refresh();
  ignored.refresh();
  optionsCache.clear();
  libraryRoots.clear();
  projectRoots.clear();
  const next = signature();
  if (next !== current) (services.clear(), usageCache.clear());
  current = next;
  return null;
}

function handle({ id, names, method, path, content, offset = 0, name = "", sheet, known, buffers = {}, source, imports, includeIgnored, copied }: Request): unknown | Promise<unknown> {
  if (method === "refresh") return rescan();
  // A package was just added: read the config again and fetch the package's types now, ahead of any checking,
  // so the first check that names it already finds them. `name` is its specifier (`npm:x@^1`), empty after an install.
  if (method === "prepare") {
    rescan();
    remote.retry();
    if (name) remote.find(name);
    return null;
  }
  if (method === "unused") return unused(path, content === undefined ? buffers : { ...buffers, [path]: content });
  if (method === "duplicates") return duplicated(path, content === undefined ? buffers : { ...buffers, [path]: content });
  // Before the overlays: stylesheets and pages are no sources, and nothing would take them out again.
  if (method === "classUses" && names) return findNames(id, path, names, content === undefined ? buffers : { ...buffers, [path]: content });
  if (method === "utility") return classes.utility(path, name);
  if (content !== undefined) overlays.write(path, content);
  for (const [file, text] of Object.entries(buffers)) overlays.write(file, text);
  if (method === "close") {
    overlays.delete(path);
    for (const s of services.values()) s.open.delete(path);
    return null;
  }

  if (method === "importPaths") return importPaths(path, name);
  if (method === "classes") return classes.list(path, known, includeIgnored);
  if (method === "classCss") return classes.css(path, name, sheet);
  if (method === "sources") return checkable(root, project.sources.filter(inProject), includeIgnored);
  if (method === "stamps") {
    return { fingerprint: fingerprint(), files: Object.fromEntries(checkable(root, project.sources.filter(inProject), includeIgnored).map((f) => [f, stamp(f)])) };
  }
  if (method === "problems") {
    // Wide services hold the whole project, so scanning it never grows the editors' own.
    const service = serviceFor(path, true);
    const source = service.getProgram()?.getSourceFile(path);
    const found: Problem[] = [...diagnose(service, path, false, project.envOf(path) === "deno"), ...crossRuntime(path)];
    return {
      env: project.envOf(path),
      deps: Object.fromEntries(depsOf(path).map((f) => [f, stamp(f)])),
      diagnostics: found.map((d) => {
        const at = source?.getLineAndCharacterOfPosition(Math.min(d.from, source.end));
        return { ...d, line: (at?.line ?? 0) + 1, column: at?.character ?? 0 };
      }),
    };
  }

  const service = serviceFor(path);
  if (method === "syntax") {
    // Parse errors only: cheap, so the editor can show them before the type check is done.
    return { env: project.envOf(path), diagnostics: diagnose(service, path, true) };
  }
  if (method === "diagnostics") {
    return { env: project.envOf(path), diagnostics: [...diagnose(service, path, false, project.envOf(path) === "deno"), ...crossRuntime(path)] };
  }
  if (method === "colors") return colors(service, path, interrupt.check);
  if (method === "deprecated") return deprecated(service, path, interrupt.check);
  if (method === "hover") return hover(service, path, offset);
  if (method === "signature") return signatureHelp(service, path, offset);
  if (method === "highlights") {
    // Every use of the name under the caret in this file, the import that brings it in included.
    const found = service.getDocumentHighlights(path, offset, [path]) ?? [];
    return found.flatMap((f) => f.fileName === path ? f.highlightSpans.map((h) => ({ from: h.textSpan.start, to: h.textSpan.start + h.textSpan.length })) : []);
  }
  if (method === "complete") {
    const typed = /[\w$]*$/.exec((overlays.get(path)?.text ?? "").slice(0, offset))![0].toLowerCase();
    // Names no file imports yet come from the libraries, only when asked for and once a letter is typed.
    const offered = imports && typed !== "";
    if (offered) offerIgnored = !!includeIgnored;
    const from = offered ? serviceFor(path, false, true) : service;
    const list = from.getCompletionsAtPosition(
      path,
      offset,
      offered ? IMPORTS : {},
    );
    // An ignored file can still be part of the program, when an open file imports it. The entry file of a library
    // stays: a package of the same repository is often used through its ignored build.
    const entryFiles = new Set(offered ? libraries(project.scopeOf(path), from.getProgram()!.getCompilerOptions(), path) : []);
    const hidden = (e: ts.CompletionEntry) => {
      const file = e.data?.fileName;
      return !offerIgnored && !!file && inProject(file) && !entryFiles.has(file) && ignored.has(file);
    };
    // The first letter, then the others in order, so `gEBI` finds getElementById.
    const matches = (word: string) => {
      if (typed && word[0] !== typed[0]) return false;
      let at = 0;
      return [...typed].every((letter) => (at = word.indexOf(letter, at) + 1) > 0);
    };
    // The types of the rows are a bonus: past this moment the rest show a name only, so a slow project
    // still answers quickly. The rows in sight come first.
    const detailUntil = Date.now() + DETAIL_BUDGET_MS;
    const starts = (e: ts.CompletionEntry) => (e.name.toLowerCase().startsWith(typed) ? 0 : 1);
    const text = from.getProgram()?.getSourceFile(path);
    const untyped = offered && list && text ? untypedImports(text, offset, libraryNames(project.scopeOf(path), path), list.entries) : [];
    const rows = list?.entries
      // TypeScript may still know such a name as a global, which adds no import.
      .filter((e) => matches(e.name.toLowerCase()) && !hidden(e) && !untyped.some((u) => u.name === e.name))
      .sort((a, b) => starts(a) - starts(b) || a.sortText.localeCompare(b.sortText) || a.name.localeCompare(b.name))
      .slice(0, 200)
      .map((e, i) => ({
        label: e.name,
        kind: e.kind,
        ...(e.source ? { source: e.source } : {}),
        ...(i < DETAILED && e.kind !== "keyword" && !e.source && Date.now() < detailUntil ? summary(service, path, offset, e.name) : {}),
      }));
    return rows && [...untyped.map((u) => ({ label: u.name, kind: "module", source: u.source })), ...rows];
  }
  if (method === "copiedName") return copiedName(service, path, offset, offset + name.length);
  if (method === "pasteImport") return copied ? pasteImport(path, offset, copied) : null;
  if (method === "importEdit") return importEdit(path, offset, name, source);
  if (method === "completionDetails") {
    const details = source
      ? importDetails(path, offset, name, source)
      : service.getCompletionEntryDetails(path, offset, name, {}, undefined, {}, undefined);
    if (!details) return null;
    const code = ts.displayPartsToString(details.displayParts);
    return {
      from: offset,
      to: offset,
      code,
      parts: colored(details.displayParts, code),
      docs: ts.displayPartsToString(details.documentation),
      tags: details.tags?.map((tag) => ({ name: tag.name, text: ts.displayPartsToString(tag.text) })),
    };
  }
  if (method === "index") {
    // In the background: build every program and its checker, so the first search has nothing to load.
    // One program per turn, so editing requests that arrive meanwhile run between them.
    syncUsages();
    indexing ??= everyService();
    indexing.shift()?.getProgram()?.getTypeChecker();
    if (indexing.length) return MORE;
    indexing = undefined;
    return null;
  }
  if (method === "usages") {
    syncUsages();
    return usages(service, everyService(), path, offset, inProject, usageCache);
  }
  if (method === "rename") return renamePlan(service, everyService(), path, offset, inProject);
  if (method === "definition") {
    // A style or an asset stands for its own file: open it.
    const spec = assetAt(overlays.get(path)?.text ?? ts.sys.readFile(path) ?? "", offset);
    const asset = spec && assetFile(spec, path, (f) => overlays.has(f) || ts.sys.fileExists(f));
    if (asset) return { path: asset, line: 1, column: 0 };
    if (isDeclaration(service, path, offset)) return { declaration: true };
    const target = service.getDefinitionAtPosition(path, offset)?.[0];
    const source = target && service.getProgram()?.getSourceFile(target.fileName);
    if (!target || !source) return null;
    const { line, character } = source.getLineAndCharacterOfPosition(target.textSpan.start);
    return { path: target.fileName, line: line + 1, column: character };
  }
  throw new Error(`Unknown method ${method}`);
}

const reply = (message: unknown) => Deno.stdout.writeSync(new TextEncoder().encode(JSON.stringify(message) + "\n"));

/**
 * Requests are handled one at a time, but not in arrival order: answers for typing (completion, hover)
 * go first and the background scan last, see `queue.ts`. Handling gives the event loop a turn after each
 * request, so requests that arrive meanwhile are seen before the next, possibly heavy, one starts.
 */
const queue = new RequestQueue<Request>();
let draining = false;
/** Ends a wait for background work early, as something more urgent has arrived. */
let wake: (() => void) | undefined;

async function drain() {
  if (draining) return;
  draining = true;
  try {
    for (let next; (next = queue.next()) !== undefined;) {
      if (typeof next === "number") {
        await new Promise<void>((done) => {
          const timer = setTimeout(done, next);
          wake = () => (clearTimeout(timer), done());
        });
        wake = undefined;
        continue;
      }
      try {
        interrupt.begin(CHECKS.has(next.method));
        const result = await handle(next);
        if (result === MORE) queue.push(next);
        else for (const id of [next.id, ...(next.also ?? [])]) reply({ id, result: result ?? null });
      } catch (error) {
        // A key arrived during a long check: it goes back in line, behind the editing requests.
        if (interrupt.isInterrupted(error)) queue.push(next);
        else for (const id of [next.id, ...(next.also ?? [])]) reply({ id, error: String(error) });
      }
      await new Promise((done) => setTimeout(done, 0));
    }
  } finally {
    draining = false;
  }
}

// The requests are read in a worker, which also raises the interrupt flag (interrupt.ts).
const input = new Worker(new URL("./stdin.ts", import.meta.url), { type: "module" });
input.onmessage = ({ data: request }: MessageEvent<Request | null>) => {
  if (request === null) return input.terminate();
  // A newer request of the same kind replaced these: the client ignores a cancelled answer.
  for (const old of queue.push(request)) reply({ id: old.id, error: "cancelled" });
  wake?.();
  void drain();
};
input.postMessage(interrupt.memory);
