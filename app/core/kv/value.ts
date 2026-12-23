/** Keys and values of Deno KV as TypeScript text, both ways. The text is only read, never run. The card uses this too. */

type Counter = { readonly value: bigint };
/** `Deno.KvU64`, which counters are made of. The card runs where there is no Deno. */
export const U64: new (value: bigint) => Counter = (globalThis as { Deno?: { KvU64?: new (value: bigint) => Counter } }).Deno?.KvU64 ?? class {
  constructor(readonly value: bigint) {}
};
export type Part = string | number | bigint | boolean | Uint8Array;
export type Key = Part[];
export type Kind = "object" | "array" | "string" | "number" | "boolean" | "bigint" | "date" | "bytes" | "counter" | "map" | "set" | "null" | "other";

const PLAIN = new Set([Object.prototype, null]);
export const kindOf = (v: unknown): Kind =>
  v === null || v === undefined ? "null" : v instanceof U64 ? "counter" : v instanceof Uint8Array ? "bytes" : v instanceof Date ? "date"
  : v instanceof Map ? "map" : v instanceof Set ? "set" : Array.isArray(v) ? "array"
  : typeof v === "object" ? (PLAIN.has(Object.getPrototypeOf(v)) ? "object" : "other") : typeof v as Kind;

const nameOf = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));

/** As someone would write it. With `wide`, on more lines when one is too long for it. */
export function textOf(v: unknown, wide = Infinity, indent = "", within: unknown[] = []): string {
  const inside = [...within, v];
  const list = (open: string, items: ((deeper: string) => string)[], close: string, pad = "") => {
    if (!items.length) return open + close;
    const one = `${open}${pad}${items.map((i) => i(indent)).join(", ")}${pad}${close}`;
    if (indent.length + one.length <= wide && !one.includes("\n")) return one;
    const deeper = `${indent}  `;
    return `${open}\n${items.map((i) => `${deeper}${i(deeper)},\n`).join("")}${indent}${close}`;
  };
  const of = (x: unknown) => (deeper: string) => textOf(x, wide, deeper, inside);
  const kind = kindOf(v);
  // Deno KV keeps those, but no text says them.
  if (typeof v === "object" && v !== null && within.includes(v)) return "(itself)";
  switch (kind) {
    case "string": return JSON.stringify(v);
    case "number": return Object.is(v, -0) ? "-0" : String(v);
    case "bigint": return `${v}n`;
    case "counter": return `new Deno.KvU64(${(v as Counter).value}n)`;
    case "date": return Number.isNaN(+(v as Date)) ? "new Date(NaN)" : `new Date(${JSON.stringify((v as Date).toISOString())})`;
    case "bytes": return `new Uint8Array([${(v as Uint8Array).join(", ")}])`;
    case "set": return list("new Set([", [...(v as Set<unknown>)].map(of), "])");
    case "map": return list("new Map([", [...(v as Map<unknown, unknown>)].map(of), "])");
    case "array": return list("[", Array.from(v as unknown[], of), "]");
    case "object": return list("{", Object.entries(v as object).map(([k, x]) => (deeper: string) => `${nameOf(k)}: ${textOf(x, wide, deeper, inside)}`), "}", " ");
    case "other": return `(${Object.prototype.toString.call(v).slice(8, -1)}) ${v instanceof Error || v instanceof RegExp ? String(v) : ""}`.trim();
    default: return String(v);
  }
}

const TOKEN = /\s+|\/\/[^\n]*|\/\*[^]*?\*\/|("(?:[^"\\\n]|\\[^])*"|'(?:[^'\\\n]|\\[^])*'|`(?:[^`\\]|\\[^])*`)|((?:0[xob][\da-f_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:e[+-]?\d+)?)n?)|([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)|([^])/giy;
type Token = { kind: "text" | "number" | "name" | "mark" | "end"; text: string; at: number };
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0", "\n": "" };

/** The value of a text such as `{ at: new Date("2026-01-01"), left: 3n }`. */
export function valueOf(text: string): unknown {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  for (let m; TOKEN.lastIndex < text.length && (m = TOKEN.exec(text));) {
    const kind = m[1] !== undefined ? "text" : m[2] !== undefined ? "number" : m[3] !== undefined ? "name" : m[4] !== undefined ? "mark" : undefined;
    if (kind) tokens.push({ kind, text: m[0], at: m.index });
  }
  tokens.push({ kind: "end", text: "", at: text.length });
  let i = 0;
  const wrong = (t: Token, why?: string): never => {
    const line = text.slice(0, t.at).split("\n").length;
    throw new Error(`Line ${line}: ${why ?? (t.kind === "end" ? "something is missing at the end." : /^["'`]$/.test(t.text) ? "this text does not end." : `${t.text.slice(0, 30)} does not belong here.`)}`);
  };
  const next = () => tokens[i++], is = (mark: string) => tokens[i].kind === "mark" && tokens[i].text === mark;
  const take = (mark: string) => (is(mark) ? next() : wrong(tokens[i]));
  /** What is between two marks, with commas. */
  const all = <T>(close: string, one: () => T): T[] => {
    const out: T[] = [];
    while (!is(close)) {
      out.push(one());
      if (!is(close)) take(",");
    }
    next();
    return out;
  };
  const string = (t: Token) => {
    if (t.text[0] === "`" && /(^|[^\\])\$\{/.test(t.text)) wrong(t, "a value cannot be worked out here. Write the text itself.");
    return t.text.slice(1, -1).replace(/\\(?:u\{([\da-f]+)\}|u([\da-f]{4})|x([\da-f]{2})|([^]))/gi, (_, a, b, c, d) => (d === undefined ? String.fromCodePoint(parseInt(a ?? b ?? c, 16)) : ESCAPES[d] ?? d));
  };
  const number = (t: Token): number | bigint => {
    const plain = t.text.replaceAll("_", ""), big = /n$/.test(plain) && !/^0x/i.test(plain) || /^0x.*n$/i.test(plain);
    try { return big ? BigInt(plain.slice(0, -1)) : Number.isNaN(Number(plain)) ? wrong(t) : Number(plain); } catch { return wrong(t); }
  };
  const read = (): unknown => {
    const t = next();
    if (t.kind === "text") return string(t);
    if (t.kind === "number") return number(t);
    if (t.kind === "mark") {
      if (t.text === "[") return all("]", read);
      if (t.text === "(") { const value = read(); take(")"); return value; }
      if (t.text === "-") {
        const n = next();
        return n.kind === "number" ? -number(n) : n.text === "Infinity" ? -Infinity : wrong(n);
      }
      if (t.text !== "{") return wrong(t);
      return Object.fromEntries(all("}", () => {
        const k = next();
        if (k.kind !== "text" && k.kind !== "number" && !(k.kind === "name" && !k.text.includes("."))) return wrong(k);
        take(":");
        return [k.kind === "text" ? string(k) : k.kind === "number" ? String(number(k)) : k.text, read()];
      }));
    }
    switch (t.text) {
      case "": return wrong(t);
      case "true": return true;
      case "false": return false;
      case "null": return null;
      case "undefined": return undefined;
      case "NaN": return NaN;
      case "Infinity": return Infinity;
    }
    if (t.text !== "new") return wrong(t, is("(") ? `${t.text}() is not a value that Deno KV keeps.` : `${t.text} is a name, not a value. Texts go in quotes.`);
    const made = next(), args = is("(") ? (next(), all(")", read)) as [any?] : [] as [any?], [arg] = args;
    try {
      switch (made.text) {
        case "Date": {
          const d = args.length ? new Date(arg) : new Date();
          return Number.isNaN(+d) && !Number.isNaN(arg) ? wrong(made, "this is not a date.") : d;
        }
        case "Uint8Array": return Array.isArray(arg) && !arg.every((b) => Number.isInteger(b) && b >= 0 && b < 256) ? wrong(made, "bytes go from 0 to 255.") : new Uint8Array(arg ?? []);
        case "Set": return new Set(arg ?? []);
        case "Map": return new Map(arg ?? []);
        case "Deno.KvU64": return typeof arg === "bigint" ? new U64(arg) : wrong(made, "a counter takes a bigint, as in 5n.");
      }
    } catch (e) {
      return wrong(made, (e as Error).message.replace(/^Line \d+: /, ""));
    }
    return wrong(made, `new ${made.text} is not a value that Deno KV keeps.`);
  };
  if (tokens.length === 1) wrong(tokens[0], "there is no value.");
  const value = read();
  if (tokens[i].kind !== "end") wrong(tokens[i]);
  return value;
}

/** The same for a key: a list of texts, numbers, bigints, booleans and bytes. */
export function keyOf(text: string, prefix = false): Key {
  const key = valueOf(text.trim() || (prefix ? "[]" : "")) as Key;
  if (!Array.isArray(key)) throw new Error('A key is a list, as in ["users", "ana"].');
  if (!key.length && !prefix) throw new Error("A key needs at least one part.");
  if (!key.every((p) => ["string", "number", "bigint", "boolean"].includes(typeof p) || p instanceof Uint8Array)) throw new Error("The parts of a key are texts, numbers, bigints, booleans or bytes.");
  return key;
}

/** A key to read, not to use: the middle of long ids is left out. */
export const shortKey = (text: string) => text.replace(/"([^"\\\s]{20,})"/g, (_, id: string) => `"${id.slice(0, 4)}…${id.slice(-5)}"`);
