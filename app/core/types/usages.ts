/**
 * Usages and renames of one symbol, as TypeScript resolves it: through imports and exports, never by name.
 * Each environment of a project is its own language service, so every one of them is asked.
 */
import ts from "typescript";
import type { UsageCache } from "./usageCache.ts";

/** A place in a file. Line from 1, column from 0, so line endings do not matter. */
export type Spot = { path: string; line: number; column: number; length: number; text: string };
export type Usages = { name: string; usages: Spot[] };
export type Edit = Spot & { prefix: string; suffix: string };
export type Plan = { name: string; edits: Edit[] } | { error: string };

type Target = { file: string; start: number; length: number };

/** The innermost node at a position, if it is a name. */
function nameAt(service: ts.LanguageService, path: string, offset: number) {
  const source = service.getProgram()?.getSourceFile(path);
  if (!source) return;
  let found: ts.Node | undefined;
  const visit = (node: ts.Node) => {
    if (offset < node.getStart(source) || offset > node.end) return;
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) found = node;
    else node.forEachChild(visit);
  };
  source.forEachChild(visit);
  return found && { node: found, source, start: found.getStart(source), text: found.getText(source) };
}

/** Names that only pass a symbol along, which is not using it. */
function isPlumbing(node: ts.Node) {
  const parent = node.parent;
  return ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent) ||
    ts.isExportSpecifier(parent) || ts.isImportEqualsDeclaration(parent) && parent.name === node ||
    ts.isExportAssignment(parent);
}

const declarations = (service: ts.LanguageService, path: string, offset: number): Target[] =>
  (service.getDefinitionAtPosition(path, offset) ?? []).map((d) => ({
    file: d.fileName,
    start: d.textSpan.start,
    length: d.textSpan.length,
  }));

const covers = (target: Target, path: string, offset: number) =>
  target.file === path && offset >= target.start && offset <= target.start + target.length;

/** Whether the position is where the symbol is declared, so a click there asks who uses it. */
export function isDeclaration(service: ts.LanguageService, path: string, offset: number) {
  const name = nameAt(service, path, offset);
  if (!name) return false;
  const found = declarations(service, path, offset);
  // `{ value }` declares a property and reads a variable: the click goes to the variable.
  if (ts.isShorthandPropertyAssignment(name.node.parent) && found.some((d) => !covers(d, path, offset))) return false;
  return found.some((d) => covers(d, path, offset));
}

function spot(service: ts.LanguageService, file: string, start: number, length: number): Spot {
  const source = service.getProgram()!.getSourceFile(file)!;
  const { line, character } = source.getLineAndCharacterOfPosition(start);
  const from = start - character;
  const end = source.text.indexOf("\n", from);
  const text = source.text.slice(from, end < 0 ? undefined : end).replace(/\r$/, "");
  return { path: file, line: line + 1, column: character, length, text };
}

const order = (a: Spot, b: Spot) => a.path.localeCompare(b.path) || a.line - b.line || a.column - b.column;

const has = (service: ts.LanguageService, file: string) => !!service.getProgram()?.getSourceFile(file);

export function usages(
  own: ts.LanguageService,
  all: ts.LanguageService[],
  path: string,
  offset: number,
  inProject: (file: string) => boolean,
  cache?: UsageCache,
): Usages | null {
  const name = nameAt(own, path, offset);
  if (!name) return null;
  const declared = declarations(own, path, offset);
  const targets = declared.length ? declared : [{ file: path, start: name.start, length: name.text.length }];
  const symbolKey = targets.map((t) => `${t.file}:${t.start}`).join("|");
  const cached = cache?.get(symbolKey);
  if (cached) return cached.result;
  const found = new Map<string, Spot>();
  const files = new Set(targets.map((t) => t.file));
  const names = new Set([name.text]);
  for (const service of [own, ...all]) {
    for (const target of targets) {
      if (!has(service, target.file)) continue;
      for (const symbol of service.findReferences(target.file, target.start) ?? []) {
        for (const { fileName, textSpan } of symbol.references) {
          files.add(fileName);
          const used = nameAt(service, fileName, textSpan.start);
          if (used) names.add(used.text);
          const key = `${fileName}:${textSpan.start}`;
          if (found.has(key) || !inProject(fileName) || targets.some((t) => covers(t, fileName, textSpan.start))) {
            continue;
          }
          if (used && isPlumbing(used.node)) continue;
          found.set(key, spot(service, fileName, textSpan.start, textSpan.length));
        }
      }
    }
  }
  const result = { name: name.text, usages: [...found.values()].sort(order) };
  cache?.set(symbolKey, { result, files, names });
  return result;
}

export function renamePlan(
  own: ts.LanguageService,
  all: ts.LanguageService[],
  path: string,
  offset: number,
  inProject: (file: string) => boolean,
): Plan {
  const name = nameAt(own, path, offset);
  if (!name) return { error: "There is no name here to rename." };
  const preferences = { allowRenameOfImportPath: false, providePrefixAndSuffixTextForRename: true };
  const info = own.getRenameInfo(path, name.start, preferences);
  if (!info.canRename) return { error: info.localizedErrorMessage };

  const declared = declarations(own, path, name.start);
  if (declared.some((d) => !inProject(d.file))) {
    return { error: `${name.text} is declared outside the project, so it cannot be renamed.` };
  }
  // From a usage or an import, rename the declaration itself. A local alias (`a as b`) is its own name.
  const [first] = declared;
  const source = first && own.getProgram()?.getSourceFile(first.file);
  const same = source && source.text.slice(first.start, first.start + first.length) === name.text;
  const shorthand = ts.isShorthandPropertyAssignment(name.node.parent);
  const target = same && !shorthand ? first : { file: path, start: name.start };

  const found = new Map<string, Edit>();
  for (const service of [own, ...all]) {
    if (!has(service, target.file)) continue;
    const places = service.findRenameLocations(target.file, target.start, false, false, preferences);
    for (const { fileName, textSpan, prefixText = "", suffixText = "" } of places ?? []) {
      if (!inProject(fileName)) return { error: `${name.text} is also used outside the project, in ${fileName}.` };
      const key = `${fileName}:${textSpan.start}`;
      if (found.has(key)) continue;
      found.set(key, { ...spot(service, fileName, textSpan.start, textSpan.length), prefix: prefixText, suffix: suffixText });
    }
  }
  return { name: name.text, edits: [...found.values()].sort(order) };
}
