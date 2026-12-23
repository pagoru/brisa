/** Changes the project's own files as a person would: only what is different, with the rest of the text as it was. */
import ts from "typescript";
import { literal, type Model, tableById, tablesOf } from "./model.ts";
import { nameOfKey } from "./shape.ts";

export type Files = { read: (path: string) => string | undefined; resolve: (from: string, specifier: string) => string };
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
  for (const s of at.source.statements) {
    if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (d.name.getText() === node.text && d.initializer) return follow(files, { ...at, node: d.initializer });
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier) || !s.moduleSpecifier.text.startsWith(".")) continue;
    const { importClause: clause } = s, named = clause?.namedBindings;
    const it = named && ts.isNamedImports(named) ? named.elements.find((e) => e.name.text === node.text) : undefined;
    if (!it && clause?.name?.text !== node.text) continue;
    const file = files.resolve(at.file, s.moduleSpecifier.text), text = files.read(file);
    if (text === undefined) return;
    const source = parse(file, text), wanted = it ? (it.propertyName ?? it.name).text : "default";
    for (const x of source.statements) {
      if (wanted === "default" && ts.isExportAssignment(x)) return follow(files, { file, source, node: x.expression });
      if (ts.isVariableStatement(x)) for (const d of x.declarationList.declarations) if (d.name.getText() === wanted && d.initializer) return follow(files, { file, source, node: d.initializer });
    }
  }
}

/** The options of the last call of `name`. */
function optionsOf(files: Files, file: string, names: string[]): Place & { node: ts.ObjectLiteralExpression } | undefined {
  const text = files.read(file);
  if (text === undefined) return;
  const source = parse(file, text);
  let found: ts.Expression | undefined;
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && names.includes(n.expression.getText().split(".").at(-1)!) && n.arguments[0]) found = n.arguments[0];
    ts.forEachChild(n, visit);
  };
  visit(source);
  const at = found && follow(files, { file, source, node: found });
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

/** Adds a migration to the list that `openKRV` gets. Nothing when that list is made by code. */
export function addMigration(files: Files, file: string, specifier: string): Record<string, string> {
  const options = optionsOf(files, file, ["openKRV"]);
  if (!options) return {};
  const item = `import(${JSON.stringify(specifier)})`, value = property(options.node, "migrations"), list = value && follow(files, { ...options, node: value });
  if (list) return ts.isArrayLiteralExpression(list.node) ? apply(files, [{ file: list.file, ...append(list.source, list.node, list.node.elements, [item], new Set()) }]) : {};
  if (options.node.properties.some((p) => nameOfProperty(p) === "migrations")) return {};
  return apply(files, [{ file: options.file, ...append(options.source, options.node, options.node.properties, [`migrations: [\n  ${item},\n]`], new Set()) }]);
}

/** Has `openKRV` open another file. The path has to be there as a text, alone or as what a variable falls back to. */
export function setPath(files: Files, file: string, path: string): Record<string, string> {
  const options = optionsOf(files, file, ["openKRV"]), value = options && property(options.node, "path");
  let at = value && follow(files, { ...options, node: value });
  while (at && ts.isBinaryExpression(at.node)) at = follow(files, { ...at, node: at.node.right });
  if (!at || !ts.isStringLiteralLike(at.node)) throw new Error(`The path of openKRV is made by code. Change it in ${file}.`);
  return apply(files, [{ file: at.file, from: at.node.getStart(at.source), to: at.node.end, text: JSON.stringify(path) }]);
}

/** The path that `openKRV` gets, when it can be told without running anything. `null` when it gets none. */
export function pathOf(files: Files, file: string, env: (name: string) => string | undefined): string | null | undefined {
  const options = optionsOf(files, file, ["openKRV"]);
  if (!options) return undefined;
  const value = property(options.node, "path");
  if (!value) return options.node.properties.some((p) => nameOfProperty(p) === "path") ? undefined : null;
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
  const found = say(follow(files, { ...options, node: value }));
  return found === NONE ? undefined : found ?? null;
}

/** The folder that the migrations of `openKRV` are in, from the first one. */
export function migrationsOf(files: Files, file: string): string | undefined {
  const text = files.read(file);
  if (text === undefined) return;
  const one = ts.preProcessFile(text, true, true).importedFiles.find((f) => /\d{4}-\d{2}-\d{2}--\d{3}[^/]*$/.test(f.fileName));
  return one && files.resolve(file, one.fileName).replace(/\/[^/]*$/, "");
}

/** Points the relative imports of a text elsewhere. */
export function reimport(text: string, to: (specifier: string) => string): string {
  const all = ts.preProcessFile(text, true, true).importedFiles.filter((f) => f.fileName.startsWith("."));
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
