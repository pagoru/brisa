/** Changes the project's own files as a person would: only what is different, with the rest of the text as it was. */
import ts from "typescript";
import { literal, type Model, tableById, tablesOf } from "./model.ts";
import { nameOfKey } from "./shape.ts";

export type Files = { read: (path: string) => string | undefined; /** The file of the project that an import leads to. */ resolve: (from: string, specifier: string) => string | undefined };
type Edit = { file: string; from: number; to: number; text: string };
type Place = { file: string; source: ts.SourceFile; node: ts.Expression };
type AnyTable = { key: readonly string[]; schema: Record<string, unknown>; indexes?: Record<string, unknown> };

export const parse = (file: string, text: string) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

/** Without `as const`, `satisfies` and parentheses. */
const bare = (node: ts.Expression): ts.Expression =>
  ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) ? bare(node.expression) : node;

/** Follows a name to what it was declared as, also in another file of the project. */
function follow(files: Files, at: Place): Place | undefined {
  const node = bare(at.node);
  if (!ts.isIdentifier(node)) return { ...at, node };
  const s = declared(node);
  if (s && ts.isVariableStatement(s)) {
    const d = s.declarationList.declarations.find((d) => d.name.getText() === node.text);
    return d?.initializer && follow(files, { ...at, node: d.initializer });
  }
  if (!s || !ts.isImportDeclaration(s)) return;
  const named = s.importClause?.namedBindings, it = named && ts.isNamedImports(named) ? named.elements.find((e) => e.name.text === node.text) : undefined;
  return it || s.importClause?.name?.text === node.text ? exported(files, at.file, (s.moduleSpecifier as ts.StringLiteral).text, it ? (it.propertyName ?? it.name).text : "default") : undefined;
}

/** What a file exports by a name, also when it passes on that of another. */
function exported(files: Files, from: string, specifier: string, wanted: string, depth = 0): Place | undefined {
  const file = files.resolve(from, specifier), text = file && files.read(file);
  if (!file || text === undefined || depth > 8) return;
  const source = parse(file, text!);
  for (const x of source.statements) {
    if (wanted === "default" && ts.isExportAssignment(x)) return follow(files, { file, source, node: x.expression });
    if (ts.isVariableStatement(x)) for (const d of x.declarationList.declarations) if (d.name.getText() === wanted && d.initializer) return follow(files, { file, source, node: d.initializer });
    if (!ts.isExportDeclaration(x)) continue;
    const to = x.moduleSpecifier as ts.StringLiteral | undefined, one = x.exportClause && ts.isNamedExports(x.exportClause) ? x.exportClause.elements.find((e) => e.name.text === wanted) : undefined;
    if (one && !to) return follow(files, { file, source, node: (one.propertyName ?? one.name) as ts.Identifier });
    const found = to && (one || !x.exportClause) ? exported(files, file, to.text, one ? (one.propertyName ?? one.name).text : wanted, depth + 1) : undefined;
    if (found) return found;
  }
}

const names = (n: ts.BindingName): string[] => ts.isIdentifier(n) ? [n.text] : n.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : names(e.name)));
/** The statement, or parameter, that a name comes from: the nearest one around it. */
function declared(name: ts.Identifier): ts.Statement | ts.ParameterDeclaration | undefined {
  for (let n: ts.Node = name.parent; n; n = n.parent) {
    if (ts.isFunctionLike(n)) { const p = n.parameters.find((p) => ts.isParameter(p) && names(p.name).includes(name.text)); if (p) return p as ts.ParameterDeclaration; }
    if (!ts.isSourceFile(n) && !ts.isBlock(n) && !ts.isModuleBlock(n)) continue;
    for (const s of n.statements) {
      if (ts.isVariableStatement(s) && s.declarationList.declarations.some((d) => names(d.name).includes(name.text))) return s;
      if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isEnumDeclaration(s)) && s.name?.text === name.text) return s;
      if (!ts.isImportDeclaration(s) || !s.importClause) continue;
      const { name: one, namedBindings: some } = s.importClause;
      if (one?.text === name.text || (some && (ts.isNamespaceImport(some) ? some.name.text === name.text : some.elements.some((e) => e.name.text === name.text)))) return s;
    }
  }
}

/** What the last call of `name` in a file gets. */
function callOf(files: Files, file: string, name: string): Place | undefined {
  const text = files.read(file);
  if (text === undefined) return;
  const source = parse(file, text);
  let found: ts.Expression | undefined;
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && name === n.expression.getText().split(".").at(-1) && n.arguments[0]) found = n.arguments[0];
    ts.forEachChild(n, visit);
  };
  visit(source);
  return found && { file, source, node: found };
}
/** Its options, of the first of `names` that is there. */
function optionsOf(files: Files, file: string, names: string[]): Place & { node: ts.ObjectLiteralExpression } | undefined {
  const call = names.map((n) => callOf(files, file, n)).find(Boolean), at = call && follow(files, call);
  return at && ts.isObjectLiteralExpression(at.node) ? at as Place & { node: ts.ObjectLiteralExpression } : undefined;
}

const nameOfProperty = (p: ts.ObjectLiteralElementLike) => p.name && (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name) || ts.isNumericLiteral(p.name)) ? p.name.text : undefined;
const property = (o: ts.ObjectLiteralExpression, name: string) => {
  const p = o.properties.find((p) => nameOfProperty(p) === name);
  return p && ts.isPropertyAssignment(p) ? p.initializer : p && ts.isShorthandPropertyAssignment(p) ? p.name : undefined;
};
/** Every property is written out, so each can be found and changed. */
const isPlain = (o: ts.ObjectLiteralExpression) => o.properties.every((p) => ts.isPropertyAssignment(p) && nameOfProperty(p) !== undefined);

type Found = { list?: Place & { node: ts.ArrayLiteralExpression }; tables: Map<string, { at: Place; element: ts.Expression }>; fixed: string };

function find(files: Files, file: string): Found {
  const options = optionsOf(files, file, ["defineKRV", "openKRV"]), none = (fixed: string): Found => ({ tables: new Map(), fixed });
  if (!options) return none("The tables are not written out in a defineKRV.");
  const value = property(options.node, "tables");
  if (!value) return none("Its defineKRV has no list of tables.");
  const list = follow(files, { ...options, node: value });
  if (!list || !ts.isArrayLiteralExpression(list.node)) return none("The list of tables is made by code.");
  const tables: Found["tables"] = new Map();
  for (const element of list.node.elements) {
    let at = follow(files, { ...list, node: element });
    // `table({ … })`
    if (at && ts.isCallExpression(at.node) && at.node.expression.getText() === "table" && at.node.arguments[0]) at = follow(files, { ...at, node: at.node.arguments[0] });
    if (!at || !ts.isObjectLiteralExpression(at.node)) continue;
    const key = property(at.node, "key"), parts = key && follow(files, { ...at, node: key });
    if (!parts || !ts.isArrayLiteralExpression(parts.node) || !parts.node.elements.every(ts.isStringLiteralLike)) continue;
    tables.set(nameOfKey(parts.node.elements.map((e) => (e as ts.StringLiteralLike).text)), { at, element });
  }
  return { list: list as Found["list"], tables, fixed: "" };
}

const partsOf = (files: Files, at: Place) => {
  const node = at.node as ts.ObjectLiteralExpression, of = (name: string) => { const v = property(node, name); return v && follow(files, { ...at, node: v }); };
  return { schema: of("schema"), indexes: of("indexes"), key: of("key") };
};

/** Why each table cannot be changed, by its name. Those that can are not there. */
export function fixedIn(files: Files, file: string, names: string[]): Record<string, string> {
  const { tables, fixed } = find(files, file), out: Record<string, string> = {};
  for (const name of names) {
    const it = tables.get(name);
    if (fixed || !it) { out[name] = fixed || "It is made by code, so it changes only there."; continue; }
    const { schema, indexes } = partsOf(files, it.at);
    if (!schema || !ts.isObjectLiteralExpression(schema.node) || !isPlain(schema.node)) out[name] = "Its schema is made by code, so it changes only there.";
    else if (indexes && (!ts.isObjectLiteralExpression(indexes.node) || !isPlain(indexes.node))) out[name] = "Its indexes are made by code, so it changes only there.";
  }
  return out;
}

const keyText = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));
const indentAt = (source: ts.SourceFile, pos: number) => /^[ \t]*/.exec(source.text.slice(source.text.lastIndexOf("\n", pos - 1) + 1))![0];

/** Takes an element out of its list, with its comma, its own comments and, when it was alone there, its line. */
function without(source: ts.SourceFile, all: ts.NodeArray<ts.Node>, i: number): Omit<Edit, "file"> {
  const { text } = source, node = all[i];
  let from = node.getFullStart(), to = node.end;
  // What follows the comma before it on the same line belongs to the one before.
  if (i > 0 || all.length > 1) {
    const line = /^[ \t]*(\/\/[^\n]*|\/\*[^\n]*?\*\/[ \t]*(?=\n))?/.exec(text.slice(from))!;
    if (i > 0 && text.slice(from + line[0].length)[0] === "\n") from += line[0].length;
  }
  const after = /^\s*,([ \t]*\/\/[^\n]*)?/.exec(text.slice(to));
  if (after) to += after[0].length;
  else if (i > 0 && !text.slice(all[i - 1].end, node.getStart(source)).includes("\n")) from = all[i - 1].end;
  return { from, to, text: "" };
}

/** Puts texts at the end of a list or an object, in its own style. */
function append(source: ts.SourceFile, node: ts.ArrayLiteralExpression | ts.ObjectLiteralExpression, all: ts.NodeArray<ts.Node>, texts: string[], gone: Set<number>): Omit<Edit, "file"> {
  const { text } = source, last = all.at(-1), many = text.slice(node.getStart(source), node.end).includes("\n");
  const close = node.end - 1, outer = indentAt(source, node.getStart(source)), inner = last && many ? indentAt(source, last.getStart(source)) : `${outer}  `;
  const block = many || !last || texts.some((t) => t.includes("\n"));
  const lines = texts.map((t) => t.replaceAll("\n", `\n${inner}`));
  if (!last) return { from: node.getStart(source) + 1, to: close, text: `\n${lines.map((t) => `${inner}${t},\n`).join("")}${outer}` };
  // After the comma and the comment of the last one.
  const comma = /^(?:\s|\/\*[^]*?\*\/|\/\/[^\n]*\n)*,/.exec(text.slice(last.end)), needs = !comma && !gone.has(all.length - 1);
  if (!block) return { from: last.end, to: comma ? last.end + comma[0].length : last.end, text: `${needs || comma ? ", " : ""}${lines.join(", ")}` };
  let at = last.end + (comma?.[0].length ?? 0);
  const rest = /^[ \t]*(\/\/[^\n]*)?/.exec(text.slice(at))![0];
  // Spaces before the close of a list on one line are not needed after it.
  if (rest.trim()) at += rest.length;
  // What was on one line closes on its own.
  return { from: needs ? last.end : at, to: many ? at : close, text: `${needs ? `,${text.slice(last.end, at)}` : ""}${lines.map((t) => `\n${inner}${t},`).join("")}${many ? "" : `\n${outer}`}` };
}

const tableText = (t: AnyTable) => `{
  key: ${literal(t.key)},
  schema: {
${Object.entries(t.schema).map(([k, v]) => `    ${keyText(k)}: ${literal(v)},`).join("\n")}
  },
${Object.keys(t.indexes ?? {}).length ? `  indexes: {\n${Object.entries(t.indexes!).map(([k, v]) => `    ${keyText(k)}: ${literal(v)},`).join("\n")}\n  },\n` : ""}}`;

/** Makes an object literal have these entries. `was` pairs a new name with the one it had. */
function rewrite(file: string, source: ts.SourceFile, node: ts.ObjectLiteralExpression, old: Record<string, unknown>, now: Record<string, unknown>, was: Record<string, string>): Edit[] {
  const edits: Edit[] = [], gone = new Set<number>(), kept = new Set(Object.values(was)), fresh: string[] = [];
  const index = (name: string) => node.properties.findIndex((p) => nameOfProperty(p) === name);
  for (const [name, value] of Object.entries(now)) {
    const before = was[name], i = before === undefined ? -1 : index(before);
    if (i < 0) { fresh.push(`${keyText(name)}: ${literal(value)}`); continue; }
    const p = node.properties[i] as ts.PropertyAssignment;
    if (before !== name) edits.push({ file, from: p.name.getStart(source), to: p.name.end, text: keyText(name) });
    if (literal(old[before]) !== literal(value)) edits.push({ file, from: p.initializer.getStart(source), to: p.initializer.end, text: literal(value) });
  }
  for (const name of Object.keys(old)) if (!kept.has(name) && index(name) >= 0) gone.add(index(name));
  for (const i of gone) edits.push({ file, ...without(source, node.properties, i) });
  if (fresh.length) edits.push({ file, ...append(source, node, node.properties, fresh, gone) });
  return edits;
}

/** The files with the tables of `now` in place of those of `old`: each path with its new text. */
export function changeTables(files: Files, file: string, old: Model, now: Model): Record<string, string> {
  const { list, tables, fixed } = find(files, file);
  if (!list) throw new Error(fixed);
  const before = tablesOf(old) as AnyTable[], after = tablesOf(now) as AnyTable[], edits: Edit[] = [], gone = new Set<number>(), fresh: string[] = [];
  for (const [i, t] of old.entries()) {
    const j = now.findIndex((x) => x.id === t.id), it = tables.get(t.name);
    if (j >= 0 && literal(before[i]) === literal(after[j])) continue;
    if (!it) throw new Error(`${t.name}: it is made by code, so it changes only there.`);
    if (j < 0) { gone.add(list.node.elements.indexOf(it.element)); continue; }
    const { schema, indexes, key } = partsOf(files, it.at);
    if (key && literal(before[i].key) !== literal(after[j].key)) edits.push({ file: key.file, from: key.node.getStart(key.source), to: key.node.end, text: literal(after[j].key) });
    // The names with their marks, in the order of the fields.
    const names = (m: Model, k: number, of: AnyTable) => new Map(m[k].fields.map((f, n) => [f.id, Object.keys(of.schema)[n]]));
    const had = names(old, i, before[i]), have = names(now, j, after[j]), was: Record<string, string> = {};
    for (const [id, name] of have) if (had.has(id)) was[name] = had.get(id)!;
    const place = schema!, object = place.node as ts.ObjectLiteralExpression;
    if (literal(before[i].schema) !== literal(after[j].schema)) edits.push(...rewrite(place.file, place.source, object, before[i].schema, after[j].schema, was));
    const x = before[i].indexes ?? {}, y = after[j].indexes ?? {};
    if (literal(x) === literal(y)) continue;
    if (indexes) edits.push(...rewrite(indexes.file, indexes.source, indexes.node as ts.ObjectLiteralExpression, x, y, Object.fromEntries(Object.keys(y).filter((n) => n in x).map((n) => [n, n]))));
    else {
      const node = it.at.node as ts.ObjectLiteralExpression;
      edits.push({ file: it.at.file, ...append(it.at.source, node, node.properties, [`indexes: {\n${Object.entries(y).map(([k, v]) => `  ${keyText(k)}: ${literal(v)},\n`).join("")}}`], new Set()) });
    }
  }
  now.forEach((t, i) => { if (!tableById(old, t.id)) fresh.push(tableText(after[i])); });
  for (const i of gone) edits.push({ file: list.file, ...without(list.source, list.node.elements, i) });
  if (fresh.length) edits.push({ file: list.file, ...append(list.source, list.node, list.node.elements, fresh, gone) });
  return apply(files, edits);
}

function apply(files: Files, edits: Edit[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of edits.sort((a, b) => b.from - a.from || b.to - a.to)) {
    const text = (out[e.file] ??= files.read(e.file)!);
    out[e.file] = text.slice(0, e.from) + e.text + text.slice(e.to);
  }
  return out;
}

/** The lists that a list is made of, the fewest that a new last one has to go in so that it is always there. */
function lists(files: Files, at: Place): (Place & { node: ts.ArrayLiteralExpression })[] | undefined {
  const { node } = at, of = (n: ts.Expression) => { const to = follow(files, { ...at, node: n }); return to && lists(files, to); };
  if (ts.isConditionalExpression(node)) { const a = of(node.whenTrue), b = of(node.whenFalse); return a && b && [...a, ...b.filter((y) => !a.some((x) => x.file === y.file && x.node.pos === y.node.pos))]; }
  if (!ts.isArrayLiteralExpression(node)) return;
  const spread = node.elements.find(ts.isSpreadElement);
  return (spread && of(spread.expression)) ?? [at as Place & { node: ts.ArrayLiteralExpression }];
}

/**
 * Adds a migration to the list that `openKRV` gets. Nothing when that list is made by code. `specifier` gets the file of
 * the list and the folder of what is in it, as each list may keep its own.
 */
export function addMigration(files: Files, file: string, specifier: (from: string, folder?: string) => string): Record<string, string> {
  const options = optionsOf(files, file, ["openKRV"]);
  if (!options) return {};
  const item = (from: string, folder?: string) => `import(${JSON.stringify(specifier(from, folder))})`, value = property(options.node, "migrations"), list = value && follow(files, { ...options, node: value });
  if (list) return apply(files, (lists(files, list) ?? []).map((l) => ({ file: l.file, ...append(l.source, l.node, l.node.elements, [item(l.file, l.node.elements.map((e) => migrationAt(files, l.file, e)).findLast(Boolean)?.replace(/\/?[^/]*$/, ""))], new Set()) })));
  if (options.node.properties.some((p) => nameOfProperty(p) === "migrations")) return {};
  return apply(files, [{ file: options.file, ...append(options.source, options.node, options.node.properties, [`migrations: [\n  ${item(options.file)},\n]`], new Set()) }]);
}

/** Has `openKRV` open another file. The path has to be there as a text, alone or as what a variable falls back to. */
export function setPath(files: Files, file: string, path: string): Record<string, string> {
  const options = optionsOf(files, file, ["openKRV"]), value = options && property(options.node, "path");
  return setText(files, value && { ...options, node: value }, path, `The path of openKRV is made by code. Change it in ${file}.`);
}
function setText(files: Files, from: Place | undefined, text: string, why: string): Record<string, string> {
  let at = from && follow(files, from);
  while (at && ts.isBinaryExpression(at.node)) at = follow(files, { ...at, node: at.node.right });
  if (!at || !ts.isStringLiteralLike(at.node)) throw new Error(why);
  return apply(files, [{ file: at.file, from: at.node.getStart(at.source), to: at.node.end, text: JSON.stringify(text) }]);
}

/** The first `Deno.openKv` of a file. */
function kvIn(files: Files, file: string): Place & { node: ts.CallExpression } | undefined {
  const text = files.read(file);
  if (text === undefined) return;
  const source = parse(file, text), visit = (n: ts.Node): ts.CallExpression | undefined => (ts.isCallExpression(n) && n.expression.getText() === "Deno.openKv" ? n : ts.forEachChild(n, visit)), node = visit(source);
  return node && { file, source, node };
}
export const opensKv = (files: Files, file: string) => !!kvIn(files, file);
/** What `Deno.openKv` gets. `null` is nothing: the database that Deno keeps for the project. */
export function kvPathOf(files: Files, file: string, env: (name: string) => string | undefined): string | null | undefined {
  const at = kvIn(files, file), arg = at?.node.arguments[0];
  return at && (arg ? textIn(files, { ...at, node: arg }, env) : null);
}
/** The same, when it has to be worked out by running it. */
export function kvPathIn(files: Files, file: string, target: (from: string, specifier: string) => string): Made | undefined {
  const at = kvIn(files, file), arg = at?.node.arguments[0];
  return at && arg && made(files, { ...at, node: arg }, arg.getText(), [arg], target);
}
/** Has `Deno.openKv` open another file, or with `null` the one that Deno keeps for the project. */
export function setKvPath(files: Files, file: string, path: string | null): Record<string, string> {
  const at = kvIn(files, file), why = `What Deno.openKv gets is made by code. Change it in ${file}.`;
  if (!at) throw new Error(`${file} has no Deno.openKv.`);
  const [arg] = at.node.arguments;
  if (arg && path !== null) return setText(files, { ...at, node: arg }, path, why);
  if (arg && !ts.isStringLiteralLike(arg)) throw new Error(why);
  return apply(files, [{ file, from: arg ? arg.getStart(at.source) : at.node.end - 1, to: arg ? at.node.arguments.end : at.node.end - 1, text: path === null ? "" : JSON.stringify(path) }]);
}
/** The name that a file exports what `Deno.openKv` gives by, if it does. */
export function kvNameOf(files: Files, file: string): string | undefined {
  const at = kvIn(files, file);
  if (!at) return;
  let n: ts.Node = at.node;
  while (ts.isAwaitExpression(n.parent) || ts.isParenthesizedExpression(n.parent) || ts.isAsExpression(n.parent)) n = n.parent;
  if (ts.isExportAssignment(n.parent)) return "default";
  const list = n.parent.parent, s = list?.parent;
  if (!ts.isVariableDeclaration(n.parent) || !ts.isIdentifier(n.parent.name) || !s || !ts.isVariableStatement(s) || !ts.isSourceFile(s.parent)) return;
  const name = n.parent.name.text;
  if (s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return name;
  for (const x of at.source.statements) {
    if (ts.isExportAssignment(x) && x.expression.getText() === name) return "default";
    const one = ts.isExportDeclaration(x) && !x.moduleSpecifier && x.exportClause && ts.isNamedExports(x.exportClause) ? x.exportClause.elements.find((e) => (e.propertyName ?? e.name).text === name) : undefined;
    if (one) return one.name.text;
  }
}
/** Whether a file takes only `name` from what it imports as `specifier`. */
export const takesOnly = (text: string, specifier: string, name: string) => parse("call.ts", text).statements.every((s) => {
  if (!ts.isImportDeclaration(s) || (s.moduleSpecifier as ts.StringLiteral).text !== specifier) return true;
  const { name: one, namedBindings: some } = s.importClause ?? {};
  return !!s.importClause && (!one || name === "default") && (!some || (ts.isNamedImports(some) && some.elements.every((e) => (e.propertyName ?? e.name).text === name)));
});

/** The path that `openKRV` gets, when it can be told without running anything. `null` when it gets none. */
export function pathOf(files: Files, file: string, env: (name: string) => string | undefined): string | null | undefined {
  const options = optionsOf(files, file, ["openKRV"]);
  if (!options) return undefined;
  const value = property(options.node, "path");
  if (!value) return options.node.properties.some((p) => nameOfProperty(p) === "path") ? undefined : null;
  return textIn(files, { ...options, node: value }, env);
}
/** A text of the code, when it can be told without running anything. `null` when what it comes from is not set. */
function textIn(files: Files, at: Place, env: (name: string) => string | undefined): string | null | undefined {
  const NONE = Symbol();
  const say = (at?: Place): string | undefined | typeof NONE => {
    if (!at) return NONE;
    const { node } = at, text = node.getText();
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isBinaryExpression(node) && /^(\?\?|\|\|)$/.test(node.operatorToken.getText())) {
      const first = say(follow(files, { ...at, node: node.left }));
      return first === undefined || first === "" ? say(follow(files, { ...at, node: node.right })) : first;
    }
    const name = /^Deno\.env\.get\(\s*["'](\w+)["']\s*\)$/.exec(text)?.[1] ?? /^process\.env\.(\w+)$/.exec(text)?.[1];
    return name ? env(name) : NONE;
  };
  const found = say(follow(files, at));
  return found === NONE ? undefined : found ?? null;
}

/** The folder that the migrations of `openKRV` are in, from the first one. */
export function migrationsOf(files: Files, file: string): string | undefined {
  const text = files.read(file);
  if (text === undefined) return;
  const one = ts.preProcessFile(text, true, true).importedFiles.find((f) => /\d{4}-\d{2}-\d{2}--\d{3}[^/]*$/.test(f.fileName));
  return one && files.resolve(file, one.fileName)?.replace(/\/[^/]*$/, "");
}

/**
 * Code that gives what a call gets, as a module of its own, for a call in a function that nothing runs. It has only what
 * that needs of the file: its imports, and the statements around it that say what its names are. `target` tells what an
 * import leads to, and `uses` are the files of the project among them.
 */
export type Made = { code: string; uses: string[] };
function made(files: Files, at: Place, expression: string, nodes: ts.Node[], target: (from: string, specifier: string) => string): Made | undefined {
  const statements = new Set<ts.Statement>(), named = new Map<string, ts.Node>(), imports = new Map<ts.Statement, Set<string>>();
  const need = (n: ts.Node): boolean => {
    if (ts.isTypeNode(n)) return true;
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      if ((ts.isPropertyAccessExpression(p) && p.name === n) || (!ts.isShorthandPropertyAssignment(p) && !ts.isVariableDeclaration(p) && (p as ts.PropertyAssignment).name === n) || (ts.isBindingElement(p) && p.propertyName === n)) return true;
      const s = declared(n);
      if (!s) return true;
      // Within what is taken along.
      for (let x: ts.Node = s.parent; x; x = x.parent) if (nodes.includes(x) || statements.has(x as ts.Statement)) return true;
      if (ts.isParameter(s) || (named.get(n.text) ?? s) !== s) return false;
      named.set(n.text, s);
      if (ts.isImportDeclaration(s)) { imports.set(s, (imports.get(s) ?? new Set()).add(n.text)); return true; }
      if (statements.has(s)) return true;
      statements.add(s);
      return !ts.forEachChild(s, (c) => !need(c));
    }
    return !ts.forEachChild(n, (c) => !need(c));
  };
  if (!nodes.every(need)) return;
  const uses = new Set<string>(), to = (specifier: string) => { const file = files.resolve(at.file, specifier); if (file) uses.add(file); return target(at.file, specifier); };
  const lines = [...imports].map(([s, some]) => {
    const { importClause, moduleSpecifier } = s as ts.ImportDeclaration, bindings = importClause!.namedBindings, all: string[] = [];
    if (importClause!.name && some.has(importClause!.name.text)) all.push(importClause!.name.text);
    if (bindings && ts.isNamespaceImport(bindings)) { if (some.has(bindings.name.text)) all.push(bindings.getText()); }
    else if (bindings) { const used = bindings.elements.filter((e) => some.has(e.name.text)); if (used.length) all.push(`{ ${used.map((e) => e.getText()).join(", ")} }`); }
    return `import ${importClause!.isTypeOnly ? "type " : ""}${all.join(", ")} from ${moduleSpecifier.getText()};`;
  });
  const code = [...lines, ...[...statements].sort((a, b) => a.pos - b.pos).map((s) => s.getText()), `export default (${expression}\n);`].join("\n");
  const own = new URL(target(at.file, `./${at.file.split("/").at(-1)}`)), path = decodeURIComponent(own.pathname);
  const meta: Record<string, string> = { url: own.href, filename: path, dirname: path.replace(/\/[^/]*$/, "") };
  return { code: reimport(code, to, true).replace(/\bimport\.meta\.(url|filename|dirname)\b/g, (_, k) => JSON.stringify(meta[k])), uses: [...uses] };
}
const within = (n: ts.Node) => { for (let p = n.parent; p; p = p.parent) if (ts.isFunctionLike(p)) return true; return false; };

/** The tables of a file whose `defineKRV` is in a function. */
export function configIn(files: Files, file: string, target: (from: string, specifier: string) => string): Made | undefined {
  const at = callOf(files, file, "defineKRV") ?? callOf(files, file, "openKRV");
  if (!at || !within(at.node)) return;
  const node = bare(at.node);
  if (!ts.isObjectLiteralExpression(node)) return made(files, at, node.getText(), [node], target);
  const parts = node.properties.filter((p) => ts.isSpreadAssignment(p) || /^(tables|validators|transforms)$/.test(nameOfProperty(p) ?? ""));
  return made(files, at, `{ ${parts.map((p) => p.getText()).join(", ")} }`, parts, target);
}
/** One option of an `openKRV` that has to be worked out by running it. */
export function optionIn(files: Files, file: string, name: "path" | "migrations", target: (from: string, specifier: string) => string): Made | undefined {
  const options = optionsOf(files, file, ["openKRV"]), value = options && property(options.node, name);
  return value && made(files, options, value.getText(), [value], target);
}
/** Whether the list of migrations is more than imports in the call itself. */
export function migrationsElsewhere(files: Files, file: string): boolean {
  const options = optionsOf(files, file, ["openKRV"]), value = options && property(options.node, "migrations"), node = value && bare(value);
  return !!node && !(ts.isArrayLiteralExpression(node) && node.elements.every(ts.isCallExpression));
}
/** The lists of migrations that `openKRV` may get, one for each way that its conditions can go. */
export type List = { name: string; files: string[] };
export function migrationLists(files: Files, file: string): List[] {
  const options = optionsOf(files, file, ["openKRV"]), value = options && property(options.node, "migrations");
  const walk = (at: Place): List[] => {
    const to = follow(files, at), name = at.node.getText();
    if (!to) return [];
    const { node } = to, of = (n: ts.Expression) => walk({ ...to, node: n });
    if (ts.isConditionalExpression(node)) return [...of(node.whenTrue), ...of(node.whenFalse)];
    if (!ts.isArrayLiteralExpression(node)) return [];
    let all: List[] = [{ name, files: [] }];
    for (const e of node.elements) {
      if (ts.isSpreadElement(e)) {
        const more = of(e.expression);
        if (more.length) all = all.flatMap((l) => more.map((m) => ({ name: more.length > 1 ? m.name : l.name, files: [...l.files, ...m.files] })));
        continue;
      }
      const one = migrationAt(files, to.file, e);
      if (one) for (const l of all) l.files.push(one);
    }
    return all;
  };
  return value ? walk({ ...options!, node: value }).filter((l) => l.files.length) : [];
}
/** What each list is called: as its name in the code, or else as the folder of its own files. */
export function environmentsOf(lists: List[]): string[] {
  const plain = lists.map((l) => (/^\w+$/.test(l.name) ? l.name.replace(/_?migrations?_?/i, "").toLowerCase() : ""));
  const folders = lists.map((l) => l.files.at(-1)!.split("/").at(-2) ?? "");
  const all = [plain, folders].find((names) => names.every(Boolean) && new Set(names).size === names.length);
  return all ?? lists.map((l, i) => (plain[i] && plain.indexOf(plain[i]) === plain.lastIndexOf(plain[i]) ? plain[i] : `list ${i + 1}`));
}
/** The file of `import("…")` in a list, or of a name that was imported. */
function migrationAt(files: Files, from: string, element: ts.Expression): string | undefined {
  const node = bare(element), s = ts.isIdentifier(node) ? declared(node) : undefined;
  const specifier = ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : s && ts.isImportDeclaration(s) ? s.moduleSpecifier : undefined;
  return specifier && ts.isStringLiteralLike(specifier) ? files.resolve(from, specifier.text) : undefined;
}
/** Whether the file gives `db` to whoever imports it. */
export const givesDb = (text: string) => parse("app.ts", text).statements.some((s) => (ts.isVariableStatement(s) && s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) && s.declarationList.declarations.some((d) => names(d.name).includes("db")))
  || (ts.isExportDeclaration(s) && s.exportClause && ts.isNamedExports(s.exportClause) && s.exportClause.elements.some((e) => e.name.text === "db")));

/** Points the relative imports of a text elsewhere, or all of them. */
export function reimport(text: string, to: (specifier: string) => string, every = false): string {
  const all = ts.preProcessFile(text, true, true).importedFiles.filter((f) => every || f.fileName.startsWith("."));
  for (const f of all.sort((a, b) => b.pos - a.pos)) {
    // `pos` is at the quote.
    const at = text.indexOf(f.fileName, f.pos), next = to(f.fileName);
    if (at >= 0 && next !== f.fileName) text = text.slice(0, at) + next + text.slice(at + f.fileName.length);
  }
  return text;
}

/** A call as a module that gives its last expression, with its imports as `to` says. */
export function moduleOf(text: string, to: (specifier: string) => string): string {
  const source = parse("call.ts", text), last = source.statements.at(-1);
  const body = last && ts.isExpressionStatement(last)
    ? `${text.slice(0, last.getStart(source))}export default await (${text.slice(last.getStart(source), last.expression.end)});` : text;
  return reimport(body, to);
}
