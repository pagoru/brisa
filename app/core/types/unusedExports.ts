/**
 * Exported names that nothing in the project uses. TypeScript only reports unused names that stay inside their
 * file, so each export is asked for its usages; imports and re-exports of it do not count (see `usages.ts`).
 */
import ts from "typescript";
import { dirname, join, resolve } from "node:path";
import { usages } from "./usages.ts";
import type { UsageCache } from "./usageCache.ts";
import type { Problem } from "./problems.ts";

/** Brisa's own code, past TypeScript's: see `UNUSED` in the client's `unusedDim.ts`. */
export const UNUSED_EXPORT = 90103;

/** Folders and files whose exports a framework reads by their name. */
const ROUTES = /\/(routes|pages|islands)\/|\/(page|layout|route|middleware|loading|error|not-found|template|default)\.[mc]?[tj]sx?$/;
const BY_CONVENTION = new Set([
  "handler", "config", "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "metadata", "generateMetadata",
  "generateStaticParams", "loader", "action", "meta", "links", "middleware",
]);

export type Exported = { name: string; start: number; isDefault: boolean };

const has = (node: ts.Node, kind: ts.SyntaxKind) => ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some((m) => m.kind === kind);

/** The names a file declares and exports. What it passes along from another file is that file's own. */
export function exportedNames(source: ts.SourceFile): Exported[] {
  // Where each top-level name is declared, for `export { a }` and `export default a`.
  const declared = new Map<string, number>();
  const found: Exported[] = [];
  const add = (name: ts.Node | undefined, exported: boolean, isDefault = false) => {
    if (!name || !ts.isIdentifier(name)) return;
    const start = name.getStart(source);
    if (!declared.has(name.text)) declared.set(name.text, start);
    if (exported) found.push({ name: name.text, start, isDefault });
  };
  const bindings = (name: ts.BindingName, exported: boolean) => {
    if (ts.isIdentifier(name)) return add(name, exported);
    for (const element of name.elements) if (ts.isBindingElement(element)) bindings(element.name, exported);
  };
  for (const node of source.statements) {
    // `declare` describes something that exists elsewhere.
    if (has(node, ts.SyntaxKind.DeclareKeyword)) continue;
    const exported = has(node, ts.SyntaxKind.ExportKeyword);
    const isDefault = has(node, ts.SyntaxKind.DefaultKeyword);
    if (ts.isVariableStatement(node)) for (const d of node.declarationList.declarations) bindings(d.name, exported);
    else if (
      ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node)
    ) add(node.name, exported, isDefault);
  }
  for (const node of source.statements) {
    const named = ts.isExportDeclaration(node) && !node.moduleSpecifier && node.exportClause;
    const names = named && ts.isNamedExports(named)
      ? named.elements.map((e) => ({ node: e.propertyName ?? e.name, isDefault: e.name.getText(source) === "default" }))
      : ts.isExportAssignment(node) && !node.isExportEquals ? [{ node: node.expression, isDefault: true }] : [];
    for (const { node: name, isDefault } of names) {
      const start = ts.isIdentifier(name) ? declared.get(name.text) : undefined;
      if (start !== undefined && ts.isIdentifier(name)) found.push({ name: name.text, start, isDefault });
    }
  }
  return [...new Map(found.map((e) => [e.start, e])).values()];
}

/** Whether the file is where a package or a tool starts, so its exports are used from outside. */
export function isEntry(root: string, file: string, read: (path: string) => string | undefined): boolean {
  if (/\.d\.[mc]?ts$|\.(config|stories)\.[mc]?[tj]sx?$/.test(file)) return true;
  const bare = (path: string) => path.replace(/(\.d)?\.[mc]?[tj]sx?$/, "");
  const targets = (value: unknown): string[] =>
    typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(targets) : [];
  for (let dir = dirname(file); dir.length >= root.length; dir = dirname(dir)) {
    for (const config of ["package.json", "deno.json", "deno.jsonc"]) {
      const text = read(join(dir, config));
      const json = text === undefined ? undefined : ts.parseConfigFileTextToJson(config, text).config;
      if (!json) continue;
      const entries = [json.main, json.module, json.types, json.exports, json.bin, json.browser].flatMap(targets);
      if (entries.some((entry) => bare(resolve(dir, entry)) === bare(file))) return true;
    }
    if (dir === root) break;
  }
  return false;
}

export function unusedExports(
  own: ts.LanguageService,
  all: ts.LanguageService[],
  path: string,
  inProject: (file: string) => boolean,
  cache?: UsageCache,
): Problem[] {
  const source = own.getProgram()?.getSourceFile(path);
  if (!source) return [];
  const route = ROUTES.test(path);
  return exportedNames(source)
    .filter((e) => !(route && (e.isDefault || BY_CONVENTION.has(e.name))))
    .filter((e) => !usages(own, all, path, e.start, inProject, cache)?.usages.length)
    .map((e) => ({
      from: e.start,
      to: e.start + e.name.length,
      error: false,
      message: `'${e.name}' is exported but never used.`,
      code: UNUSED_EXPORT,
    }));
}
