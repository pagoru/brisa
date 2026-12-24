/** Changes `http-client.env.json` and its private twin without touching their comments or order. */
import { applyEdits, createScanner, findNodeAtLocation, modify, parse, parseTree, SyntaxKind, type Node, type ParseError } from "jsonc-parser";
import { ENV_FILES } from "@brisa/parts/http/variables";

export const [PUBLIC, PRIVATE] = ENV_FILES;
export const SHARED = "$shared";

/** The texts of one folder's two files, "" for one that does not exist. */
export type Texts = {
  open: string;
  secret: string;
  /** Where each variable and environment was first seen. Rows and columns stay there, whichever file they move to. */
  order: { variables: string[]; environments: string[] };
};
export type Row = { name: string; secret: boolean; values: Record<string, string> };

type Tree = Record<string, Record<string, unknown>>;
const isObject = (value: unknown): value is object => typeof value === "object" && value !== null && !Array.isArray(value);

const read = (text: string): Tree => {
  const found = parse(text, [], { allowTrailingComma: true });
  return isObject(found) ? Object.fromEntries(Object.entries(found).filter(([, values]) => isObject(values))) as Tree : {};
};

/** Whether a text cannot be edited safely: it is not JSON, or not an object. */
export function broken(text: string) {
  if (!text.trim()) return false;
  const errors: ParseError[] = [];
  return !isObject(parse(text, errors, { allowTrailingComma: true })) || errors.length > 0;
}

/** The known ones in their order, then the rest as they come. */
const ordered = (names: Iterable<string>, order: string[]) => {
  const all = new Set(names);
  return [...order.filter((n) => all.has(n)), ...[...all].filter((n) => !order.includes(n))];
};

/** The whole lines a node is on, or nothing when it shares them with other parts. */
function linesOf(text: string, { offset, length }: Node) {
  const from = text.lastIndexOf("\n", offset - 1) + 1;
  const end = text.indexOf("\n", offset + length);
  const to = end < 0 ? text.length : end + 1;
  return /^\s*$/.test(text.slice(from, offset)) && /^\s*,?\s*(\/\/.*)?$/.test(text.slice(offset + length, to).trimEnd()) ? { from, to } : undefined;
}

/** Where the comma after a node is, or -1. Comments may stand between them. */
function commaAfter(text: string, { offset, length }: Node) {
  const scanner = createScanner(text, true);
  scanner.setPosition(offset + length);
  return scanner.scan() === SyntaxKind.CommaToken ? scanner.getTokenOffset() : -1;
}

/**
 * Sets a value, or takes it out when it is undefined. What is added goes where the order has it, so moving a
 * variable to the other file and back changes nothing. jsonc-parser's own way to add and remove takes the comments
 * beside a line with it, so for an object with a line for each property the lines are changed here.
 */
const set = (t: Texts, at: "open" | "secret", path: string[], value: unknown): Texts => {
  const text = t[at].trim() ? t[at] : "{}\n";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const order = path.length > 1 ? t.order.variables : t.order.environments, own = order.indexOf(path.at(-1)!);
  const getInsertionIndex = (there: string[]) => {
    const next = own < 0 ? -1 : there.findIndex((n) => order.indexOf(n) > own);
    return next < 0 ? there.length : next;
  };
  const tree = parseTree(text, [], { allowTrailingComma: true });
  const found = tree && findNodeAtLocation(tree, path)?.parent;
  const siblings = (found?.parent ?? (tree && (path.length > 1 ? findNodeAtLocation(tree, path.slice(0, -1)) : tree)))?.children ?? [];
  const done = (next: string) => ({ ...t, [at]: next });

  if (found && value === undefined) {
    const lines = linesOf(text, found), index = siblings.indexOf(found), before = siblings[index - 1];
    if (lines && siblings.length > 1) {
      const comma = before && index === siblings.length - 1 ? commaAfter(text, before) : -1;
      const head = comma < 0 ? text.slice(0, lines.from) : text.slice(0, comma) + text.slice(comma + 1, lines.from);
      return done(head + text.slice(lines.to));
    }
  } else if (!found && value !== undefined && siblings.length) {
    const index = getInsertionIndex(siblings.map((n) => n.children![0].value));
    const beside = siblings[Math.max(0, index - 1)], lines = linesOf(text, beside);
    if (lines) {
      const line = `${/^\s*/.exec(text.slice(lines.from))![0]}${JSON.stringify(path.at(-1))}: ${JSON.stringify(value)}`;
      if (index === 0) return done(`${text.slice(0, lines.from)}${line},${eol}${text.slice(lines.from)}`);
      const end = beside.offset + beside.length, comma = commaAfter(text, beside) >= 0;
      return done(`${text.slice(0, end)}${comma ? "" : ","}${text.slice(end, lines.to)}${line}${comma ? "," : ""}${eol}${text.slice(lines.to)}`);
    }
  }
  return done(applyEdits(text, modify(text, path, value, { formattingOptions: { insertSpaces: true, tabSize: 2, eol }, getInsertionIndex })));
};

export const names = (t: Texts) => ordered([...Object.keys(read(t.open)), ...Object.keys(read(t.secret))], t.order.environments).filter((n) => n !== SHARED);

/** Notes what is there now, after a change or a read. */
export const settle = (t: Texts): Texts => ({ ...t, order: { variables: rows(t).map((r) => r.name), environments: names(t) } });

/** A row for each variable. It is secret when the private file has it. */
export function rows(t: Texts): Row[] {
  const all = new Map<string, Row>();
  for (const [secret, tree] of [[false, read(t.open)], [true, read(t.secret)]] as const) {
    for (const [env, values] of Object.entries(tree)) {
      for (const [name, value] of Object.entries(values)) {
        const row = all.get(name) ?? { name, secret, values: {} };
        row.secret ||= secret;
        row.values[env] = typeof value === "string" ? value : JSON.stringify(value);
        all.set(name, row);
      }
    }
  }
  return ordered(all.keys(), t.order.variables).map((name) => all.get(name)!);
}

const side = (row: Row) => (row.secret ? "secret" : "open");

/** An empty value is taken out, so the one for all environments applies. */
export function setValue(t: Texts, row: Row, env: string, value: string): Texts {
  const at = side(row);
  // The last value stays, though empty: without any, the variable would be gone.
  const keep = value || !Object.keys(row.values).some((e) => e !== env);
  if (!keep && row.values[env] === undefined) return t;
  let out = set(t, at, [env, row.name], keep ? value : undefined);
  // An empty one was only there to hold the name; it would be sent in place of the one for all.
  if (value) for (const [other, v] of Object.entries(row.values)) if (!v && other !== env) out = set(out, at, [other, row.name], undefined);
  return out;
}

export const addVariable = (t: Texts, name: string): Texts => set(t, "open", [SHARED, name], "");

export function removeVariable(t: Texts, name: string): Texts {
  let out = t;
  for (const at of ["open", "secret"] as const) for (const [env, values] of Object.entries(read(t[at]))) if (name in values) out = set(out, at, [env, name], undefined);
  return out;
}

/** Moves a variable's values to the other file. */
export function setSecret(t: Texts, row: Row, secret: boolean): Texts {
  const at = secret ? "secret" : "open";
  let out = removeVariable(t, row.name);
  for (const [env, value] of Object.entries(row.values)) out = set(out, at, [env, row.name], value);
  // An environment left with nothing in the file it came from is only noise there.
  const from = secret ? "open" : "secret", there = read(out[at]);
  for (const [env, values] of Object.entries(read(out[from]))) if (row.values[env] !== undefined && env in there && !Object.keys(values).length) out = set(out, from, [env], undefined);
  return out;
}

/** Writes the new name over the old one, so it keeps its place. */
function renameKey(text: string, path: string[], to: string) {
  const tree = text && parseTree(text), key = tree && findNodeAtLocation(tree, path)?.parent?.children?.[0];
  return key ? text.slice(0, key.offset) + JSON.stringify(to) + text.slice(key.offset + key.length) : text;
}

export function renameVariable(t: Texts, from: string, to: string): Texts {
  const out = { ...t, order: { ...t.order, variables: t.order.variables.map((n) => (n === from ? to : n)) } };
  for (const at of ["open", "secret"] as const) for (const env of Object.keys(read(t[at]))) out[at] = renameKey(out[at], [env, from], to);
  return out;
}

export const addEnvironment = (t: Texts, name: string): Texts => set(t, "open", [name], {});
export const renameEnvironment = (t: Texts, from: string, to: string): Texts => ({
  open: renameKey(t.open, [from], to),
  secret: renameKey(t.secret, [from], to),
  order: { ...t.order, environments: t.order.environments.map((n) => (n === from ? to : n)) },
});
export function removeEnvironment(t: Texts, name: string): Texts {
  let out = t;
  for (const at of ["open", "secret"] as const) if (name in read(t[at])) out = set(out, at, [name], undefined);
  return out;
}
