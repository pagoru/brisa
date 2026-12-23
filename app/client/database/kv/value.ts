/** Keys and values of Deno KV as TypeScript text, both ways. The text is only read, never run. */
import { javascriptLanguage } from "@codemirror/lang-javascript";

/** `Deno.KvU64`, which counters are made of. */
export class U64 {
  constructor(readonly value: bigint) {}
}
export type Part = string | number | bigint | boolean | Uint8Array;
export type Key = Part[];
export type Kind = "object" | "array" | "string" | "number" | "boolean" | "bigint" | "date" | "bytes" | "counter" | "map" | "set" | "null" | "other";

export const kindOf = (v: unknown): Kind =>
  v === null || v === undefined ? "null" : v instanceof U64 ? "counter" : v instanceof Uint8Array ? "bytes" : v instanceof Date ? "date" : v instanceof Map ? "map" : v instanceof Set ? "set" : Array.isArray(v) ? "array" : typeof v === "object" ? "object" : (typeof v as Kind);

const name = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));

/** As someone would write it. With `wide`, on more lines when one is too long for it. */
export function textOf(v: unknown, wide = Infinity, indent = ""): string {
  const list = (open: string, items: ((deeper: string) => string)[], close: string, pad = "") => {
    if (!items.length) return open + close;
    const one = `${open}${pad}${items.map((i) => i(indent)).join(", ")}${pad}${close}`;
    if (indent.length + one.length <= wide && !one.includes("\n")) return one;
    const deeper = `${indent}  `;
    return `${open}\n${items.map((i) => `${deeper}${i(deeper)},\n`).join("")}${indent}${close}`;
  };
  const of = (x: unknown) => (deeper: string) => textOf(x, wide, deeper);
  switch (kindOf(v)) {
    case "null": return String(v);
    case "string": return JSON.stringify(v);
    case "bigint": return `${v}n`;
    case "counter": return `new Deno.KvU64(${(v as U64).value}n)`;
    case "date": return `new Date(${JSON.stringify((v as Date).toISOString())})`;
    case "bytes": return list("new Uint8Array([", [...(v as Uint8Array)].map((b) => () => String(b)), "])").replace(/,\n\s+/g, ", ");
    case "set": return list("new Set([", [...(v as Set<unknown>)].map(of), "])");
    case "map": return list("new Map([", [...(v as Map<unknown, unknown>)].map(of), "])");
    case "array": return list("[", (v as unknown[]).map(of), "]");
    case "object": return list("{", Object.entries(v as object).map(([k, x]) => (deeper: string) => `${name(k)}: ${textOf(x, wide, deeper)}`), "}", " ");
    default: return String(v);
  }
}

/** The value of a text such as `{ at: new Date("2026-01-01"), left: 3n }`. */
export function valueOf(text: string): unknown {
  const source = `(${text}\n)`, tree = javascriptLanguage.parser.parse(source);
  const wrong = (n: { from: number; to: number }, why?: string): never => {
    const line = source.slice(0, n.from).split("\n").length, bit = source.slice(n.from, n.to).trim().slice(0, 30);
    throw new Error(`Line ${line}: ${why ?? (bit ? `${bit} is not a value that Deno KV keeps.` : "something is missing here.")}`);
  };
  tree.iterate({ enter: (n) => { if (n.type.isError) wrong(n, "this does not read as TypeScript."); } });
  const read = (n: any): any => {
    const t = source.slice(n.from, n.to), inner = () => { const all = []; for (let c = n.firstChild; c; c = c.nextSibling) if (!/^[[\](){},]$|Comment$/.test(c.name)) all.push(c); return all; };
    switch (n.name) {
      case "ParenthesizedExpression": { const all = inner(); if (all.length !== 1) wrong(n, "there is no value."); return read(all[0]); }
      case "String": { try { return JSON.parse(t[0] === "'" ? `"${t.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"')}"` : t); } catch { return wrong(n); } }
      case "TemplateString": return n.firstChild ? wrong(n) : t.slice(1, -1);
      case "Number": return /n$/.test(t) ? BigInt(t.slice(0, -1).replace(/_/g, "")) : Number(t.replace(/_/g, ""));
      case "BooleanLiteral": return t === "true";
      case "null": return null;
      case "VariableName": return t === "undefined" ? undefined : t === "NaN" ? NaN : t === "Infinity" ? Infinity : wrong(n, `${t} is a name, not a value. Texts go in quotes.`);
      case "UnaryExpression": return t[0] === "-" ? -(read(n.lastChild) as number) : wrong(n);
      case "ArrayExpression": return inner().map(read);
      case "ObjectExpression": return Object.fromEntries(inner().map((p) => {
        const k = p.firstChild, v = p.lastChild;
        if (p.name !== "Property" || k === v || !/^(PropertyDefinition|String|Number)$/.test(k.name)) return wrong(p);
        return [k.name === "String" ? read(k) : source.slice(k.from, k.to), read(v)];
      }));
      case "NewExpression": {
        const made = n.firstChild.nextSibling, what = source.slice(made.from, made.to), args = n.getChild("ArgList"), all: any[] = [];
        for (let c = args?.firstChild; c; c = c.nextSibling) if (!/^[(),]$/.test(c.name)) all.push(read(c));
        if (what === "Date") { const d = all.length ? new Date(all[0]) : new Date(); return Number.isNaN(+d) ? wrong(n, "this is not a date.") : d; }
        if (what === "Uint8Array") return new Uint8Array(all[0] ?? []);
        if (what === "Set") return new Set(all[0] ?? []);
        if (what === "Map") return new Map(all[0] ?? []);
        if (what === "Deno.KvU64") return typeof all[0] === "bigint" ? new U64(all[0]) : wrong(n, "a counter takes a bigint, as in 5n.");
        return wrong(n);
      }
      default: return wrong(n);
    }
  };
  return read(tree.topNode.firstChild!.firstChild);
}

/** The same for a key: a list of texts, numbers, bigints, booleans and bytes. */
export function keyOf(text: string, prefix = false): Key {
  const key = valueOf(text.trim() || (prefix ? "[]" : "")) as Key;
  if (!Array.isArray(key)) throw new Error('A key is a list, as in ["users", "ana"].');
  if (!key.length && !prefix) throw new Error("A key needs at least one part.");
  const bad = key.find((p) => !["string", "number", "bigint", "boolean"].includes(typeof p) && !(p instanceof Uint8Array));
  if (bad !== undefined || key.some((p) => p === undefined)) throw new Error("The parts of a key are texts, numbers, bigints, booleans or bytes.");
  return key;
}

/** A key to read, not to use: the middle of long ids is left out. */
export const shortKey = (text: string) => text.replace(/"([^"\\\s]{20,})"/g, (_, id: string) => `"${id.slice(0, 4)}…${id.slice(-5)}"`);
