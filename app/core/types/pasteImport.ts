/** The import that comes with a copied name: what the name stands for, and the edit that adds its import elsewhere. */
import ts from "typescript";
import { dirname, relative } from "node:path";
import { IMPORTS } from "./importPrefs.ts";
import type { Copied, TextEdit } from "./pasteTypes.ts";

type Library = { spec: string; file: string };
export type Around = {
  /** What `spec` leads to from the file that is pasted in. */
  resolve: (spec: string) => string | undefined;
  /** The libraries that file can import, with their entry files. */
  libraries: () => Library[];
  /** Whether a file belongs to the project, not to a library. */
  inProject: (file: string) => boolean;
  host: ts.LanguageServiceHost;
  /** The import map's name for a path in a new import. */
  aliased: (insert: string) => string;
};

const isRelative = (spec: string) => /^(\.\.?(\/|$)|\/|[A-Za-z]:[\\/])/.test(spec);

function identifierAt(source: ts.SourceFile, from: number, to: number): ts.Identifier | undefined {
  let found: ts.Identifier | undefined;
  const visit = (node: ts.Node) => {
    if (found || from < node.getStart(source) || to > node.end) return;
    if (ts.isIdentifier(node)) {
      if (node.getStart(source) === from && node.end === to) found = node;
    } else ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  return found;
}

/** Packages ship the same types twice, as `a.d.ts` and `a.d.cts`: either one stands for the other. */
const sameFile = (a: string, b: string) => a.replace(/\.[mc]([tj]s)$/, ".$1") === b.replace(/\.[mc]([tj]s)$/, ".$1");

const unalias = (checker: ts.TypeChecker, symbol: ts.Symbol) =>
  symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;

const declaredIn = (symbol: ts.Symbol | undefined) => symbol?.declarations?.[0];

/** The name under which a module exports what `declaration` declares: its own, or `default`. */
function exportedAs(checker: ts.TypeChecker, module: ts.Symbol, name: string, matches: (declaration: ts.Declaration) => boolean) {
  // Not in the public types: also the members of `export =`, as Node's modules have. Auto-import uses it too.
  const all = (checker as ts.TypeChecker & { getExportsAndPropertiesOfModule(module: ts.Symbol): ts.Symbol[] }).getExportsAndPropertiesOfModule(module);
  const same = (symbol: ts.Symbol) => {
    const declaration = declaredIn(unalias(checker, symbol));
    return !!declaration && matches(declaration);
  };
  const own = all.find((e) => e.name === name && same(e));
  return own ?? all.find((e) => e.name === "default" && same(e));
}

/**
 * A declaration with `export` before it that its module does not list, as the file has a syntax error: an open
 * brace above puts it inside a block.
 */
function brokenExport(program: ts.Program, source: ts.SourceFile, name: string): ts.Declaration | undefined {
  if (!program.getSyntacticDiagnostics(source).length) return;
  let found: ts.Declaration | undefined;
  const visit = (node: ts.Node) => {
    // What a namespace exports is not exported by the file.
    if (found || ts.isModuleDeclaration(node)) return;
    const named = ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node);
    const flags = named && node.name && ts.isIdentifier(node.name) && node.name.text === name ? ts.getCombinedModifierFlags(node) : 0;
    if (flags & ts.ModifierFlags.Export && !(flags & ts.ModifierFlags.Default)) found = node as ts.Declaration;
    else ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The `declare module "x"` around a declaration. */
function ambientModule(node: ts.Node | undefined): ts.ModuleDeclaration | undefined {
  for (; node; node = node.parent) if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name)) return node;
}

/** What the text between `from` and `to` stands for, if it is one whole name that a module exports. */
export function copiedName(service: ts.LanguageService, path: string, from: number, to: number): Copied | null {
  const program = service.getProgram();
  const source = program?.getSourceFile(path);
  const node = source && identifierAt(source, from, to);
  if (!program || !node) return null;
  const checker = program.getTypeChecker();
  const parent = node.parent;
  const symbol = ts.isShorthandPropertyAssignment(parent)
    ? checker.getShorthandAssignmentValueSymbol(parent)
    : ts.isExportSpecifier(parent) ? checker.getExportSpecifierLocalTargetSymbol(node) : checker.getSymbolAtLocation(node);
  if (!symbol) return null;
  const name = node.text;
  const declaration = declaredIn(unalias(checker, symbol));
  if (!declaration) return null;
  const file = declaration.getSourceFile().fileName;

  const ambient = ambientModule(declaration);
  const module = checker.getSymbolAtLocation(ambient ? ambient.name : declaration.getSourceFile());
  if (!(module && exportedAs(checker, module, name, (d) => d === declaration)) && brokenExport(program, declaration.getSourceFile(), name) !== declaration) return null;

  // Used through an import: the same module serves elsewhere, unless its path depends on the folder.
  const used = symbol.declarations?.find(ts.isImportSpecifier);
  const through = used && !used.propertyName ? used.parent.parent.parent.moduleSpecifier : undefined;
  const spec = through && ts.isStringLiteral(through) && !isRelative(through.text) ? through.text : ambient?.name.text;
  return { name, file, ...(spec ? { spec } : {}) };
}

/** The path from the folder of one file to another file, as an import has it. */
const relativeTo = (from: string, to: string) => {
  const path = relative(dirname(from), to).replaceAll("\\", "/");
  return path.startsWith(".") ? path : `./${path}`;
};

/** Not in the public types of TypeScript: what its own auto-import writes paths with. */
type Specifiers = {
  createModuleSpecifierResolutionHost(program: ts.Program, host: ts.LanguageServiceHost): unknown;
  moduleSpecifiers: {
    getModuleSpecifiers(module: ts.Symbol, checker: ts.TypeChecker, options: ts.CompilerOptions, from: ts.SourceFile, host: unknown, preferences: ts.UserPreferences): readonly string[];
  };
};

/** Where a name is no use of a variable or a type: a member, a key, or a part of an import. */
function isOther(node: ts.Identifier) {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent)) return parent.name === node;
  if (ts.isQualifiedName(parent)) return parent.right === node;
  return ts.isPropertyAssignment(parent) && parent.name === node || ts.isJsxAttribute(parent) || ts.isClassElement(parent) && parent.name === node ||
    ts.isTypeElement(parent) && parent.name === node || ts.isEnumMember(parent) && parent.name === node || ts.isBindingElement(parent) && parent.propertyName === node ||
    ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent) || ts.isLabeledStatement(parent) || ts.isMetaProperty(parent);
}

/** Adds `name` to the file's import of `spec`, or a new import after the last one, in the file's own style. */
export function addImport(source: ts.SourceFile, spec: string, name: string, kind: "value" | "type" | "default"): TextEdit[] {
  // One that is still being written may have no module yet.
  const imports = source.statements.filter((s): s is ts.ImportDeclaration & { moduleSpecifier: ts.StringLiteral } => ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier));
  const word = kind === "type" ? `type ${name}` : name;
  for (const one of imports) {
    const clause = one.importClause;
    if (!clause || one.moduleSpecifier.text !== spec) continue;
    const named = clause.namedBindings;
    if (kind === "default") {
      if (clause.name || clause.isTypeOnly || !named) continue;
      return [{ from: named.getStart(source), to: named.getStart(source), insert: `${name}, ` }];
    }
    if (clause.isTypeOnly && kind !== "type") continue;
    if (named && !ts.isNamedImports(named)) continue;
    const added = clause.isTypeOnly ? name : word;
    if (!named) {
      // `import type X, { Y }` is not allowed.
      if (clause.isTypeOnly) continue;
      return [{ from: clause.end, to: clause.end, insert: `, { ${added} }` }];
    }
    const last = named.elements.at(-1);
    if (!last) return [{ from: named.getStart(source), to: named.end, insert: `{ ${added} }` }];
    // A list with one name per line stays so.
    const before = source.text.slice(named.getStart(source), last.getStart(source));
    const gap = /\n[ \t]*$/.exec(before)?.[0] ?? " ";
    return [{ from: last.end, to: last.end, insert: `,${gap}${added}` }];
  }
  const model = imports.at(-1);
  const quote = model?.moduleSpecifier.getText(source)[0] ?? (/^[^"\n]*'/m.test(source.text) && !source.text.includes('"') ? "'" : '"');
  const semi = model && !model.getText(source).endsWith(";") ? "" : ";";
  const line = `import ${kind === "default" ? name : `{ ${word} }`} from ${quote}${spec}${quote}${semi}`;
  if (model) return [{ from: model.end, to: model.end, insert: `\n${line}` }];
  const first = source.statements[0];
  // Under what heads the file: `#!`, a comment about the whole file, and "use client".
  const prologue = source.statements.filter((s, i, all) => all.slice(0, i + 1).every((p) => ts.isExpressionStatement(p) && ts.isStringLiteral(p.expression))).at(-1);
  if (prologue) return [{ from: prologue.end, to: prologue.end, insert: `\n\n${line}` }];
  const comments = first ? ts.getLeadingCommentRanges(source.text, first.getFullStart()) ?? [] : [];
  const head = comments.findLast((c) => /^\r?\n[ \t]*\r?\n/.test(source.text.slice(c.end)));
  if (head) return [{ from: head.end, to: head.end, insert: `\n\n${line}` }];
  const start = ts.getShebang(source.text)?.length;
  return start ? [{ from: start, to: start, insert: `\n${line}` }] : [{ from: 0, to: 0, insert: `${line}\n\n` }];
}

/** The edit that imports a copied name in `path`, where it was pasted up to `offset`. Null when it needs none, or cannot be imported. */
export function pasteEdit(service: ts.LanguageService, path: string, offset: number, copied: Copied, around: Around): TextEdit[] | null {
  const { name, file } = copied;
  if (file === path) return null;
  const program = service.getProgram();
  const source = program?.getSourceFile(path);
  const node = source && identifierAt(source, offset - name.length, offset);
  if (!program || !source || !node || node.text !== name || isOther(node)) return null;
  const checker = program.getTypeChecker();
  const every = ts.SymbolFlags.Value | ts.SymbolFlags.Type | ts.SymbolFlags.Namespace | ts.SymbolFlags.Alias;
  // The file has the name already: imported, declared, or a parameter around it.
  if (checker.getSymbolsInScope(node, every).some((s) => s.name === name && s.declarations?.some((d) => d.getSourceFile() === source))) return null;

  const from = (module: ts.Symbol | undefined, spec: string) => {
    const found = module && exportedAs(checker, module, name, (d) => sameFile(d.getSourceFile().fileName, file));
    if (!found) return;
    const kind = found.name === "default" && name !== "default" ? "default" : unalias(checker, found).flags & ts.SymbolFlags.Value ? "value" : "type";
    return addImport(source, spec, name, kind);
  };
  const moduleOf = (entry: string | undefined) => {
    const found = entry ? program.getSourceFile(entry) : undefined;
    return found && checker.getSymbolAtLocation(found);
  };

  const known = () => {
    const ambient = copied.spec && checker.getAmbientModules().find((m) => m.name === `"${copied.spec}"`);
    return copied.spec && from(ambient || moduleOf(around.resolve(copied.spec)), copied.spec) || undefined;
  };
  if (!around.inProject(file)) {
    const edit = known();
    if (edit) return edit;
    for (const { spec, file: entry } of around.libraries()) {
      const edit = from(moduleOf(entry), spec);
      if (edit) return edit;
    }
  }
  // As auto-import completion finds it: the shortest path to a project file, or a package's subpath.
  const preferences: ts.UserPreferences = { ...IMPORTS, preferTypeOnlyAutoImports: true };
  for (const entry of service.getCompletionsAtPosition(path, offset, preferences)?.entries ?? []) {
    if (entry.name !== name || !entry.source) continue;
    const module = moduleOf(entry.data?.fileName);
    if (!module || !exportedAs(checker, module, name, (d) => sameFile(d.getSourceFile().fileName, file))) continue;
    const details = service.getCompletionEntryDetails(path, offset, name, {}, entry.source, preferences, entry.data);
    const changes = details?.codeActions?.[0]?.changes.find((c) => c.fileName === path)?.textChanges;
    if (!changes) continue;
    const spec = /\bfrom\s*(["'])(.*?)\1/.exec(changes.map((c) => c.newText).join(""))?.[2];
    // The files of a library are never named by their path.
    if (spec && isRelative(spec) && !around.inProject(file)) continue;
    if (!spec) return changes.map(({ span, newText }) => ({ from: span.start, to: span.start + span.length, insert: newText }));
    const edit = from(module, around.aliased(`"${spec}"`).slice(1, -1));
    if (edit) return edit;
  }
  // Completion offers no types where a value goes, as on an empty line, and nothing for another environment.
  const module = moduleOf(file);
  if (module) {
    const { createModuleSpecifierResolutionHost: hostFor, moduleSpecifiers } = ts as unknown as Specifiers;
    const [spec] = moduleSpecifiers.getModuleSpecifiers(module, checker, program.getCompilerOptions(), source, hostFor(program, around.host), preferences);
    const edit = spec && (around.inProject(file) || !isRelative(spec)) && from(module, around.aliased(`"${spec}"`).slice(1, -1));
    if (edit) return edit;
  }
  const edit = known();
  if (edit) return edit;
  // The file that exports it has an error that hides the export.
  const declaring = around.inProject(file) ? program.getSourceFile(file) : undefined;
  const hidden = declaring && brokenExport(program, declaring, name);
  if (!declaring || !hidden) return null;
  const spec = around.aliased(`"${relativeTo(path, file)}"`).slice(1, -1);
  return addImport(source, spec, name, ts.isTypeAliasDeclaration(hidden) || ts.isInterfaceDeclaration(hidden) ? "type" : "value");
}
