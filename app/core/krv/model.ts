/** The tables as the diagram draws them: read from `defineKRV`, written back as its source, and what a migration has to do between two of them. */
export type Kind = "string" | "number" | "boolean" | "date" | "bigint" | "unknown" | "choice" | "object" | "custom" | "ref" | /** Anything else that the project wrote, kept as its text. */ "code";
export type Field = {
  id: string;
  name: string;
  kind: Kind;
  /** The choices, by their text. */
  options?: string[];
  /** Of an object `{ city: string }`, or the name of a validator. */
  text?: string;
  /** The table it refers to, by its id. */
  ref?: string;
  shape: "" | "[]" | "{}";
  optional: boolean;
  /** `&`, `*`, `#`, `~` or nothing. */
  stored: string;
  key: boolean;
  /** Its name in the key. Kept once there are rows. */
  placeholder?: string;
  index: "" | "index" | "unique";
  /** The name of its index, when it is not the usual one. */
  indexName?: string;
};
/** An index that the diagram does not make: of several fields, by their ids, or with an option of its own. */
export type Index = { name: string; fields: string[]; unique?: boolean; using?: unknown };
export type Table = { id: string; name: string; fields: Field[]; x: number; y: number; more?: Index[]; /** Why the diagram cannot change it. */ fixed?: string };
export type Model = Table[];

export const uid = () => crypto.randomUUID().slice(0, 8);
export const singular = (name: string) => name.split(".").at(-1)!.replace(/ies$/, "y").replace(/(ss|us)$/, "$1 ").replace(/s$/, "").trim();
export const field = (part: Partial<Field> & { name: string }): Field => ({ id: uid(), kind: "string", shape: "", optional: false, stored: "", key: false, index: "", ...part });
export const newTable = (name: string, x: number, y: number, fields: Field[] = []): Table => ({ id: uid(), name, x, y, fields: [field({ name: "id", key: true }), ...fields] });
export const keyField = (t?: Table) => t?.fields.filter((f) => f.key).at(-1);
const placeholderOf = (t: Table, f: Field) => f.placeholder ?? (f.name === "id" ? `${singular(t.name)}Id` : f.name);
export const tableById = (m: Model, id?: string) => m.find((t) => t.id === id);

const refText = (m: Model, f: Field) => {
  const to = tableById(m, f.ref), key = keyField(to);
  return to && key ? `{${to.name}.${placeholderOf(to, key)}}` : "string";
};
const objectOf = (text = "") => Object.fromEntries(text.replace(/^\s*\{|\}\s*$/g, "").split(",").flatMap((part) => {
  const [name, type = "string"] = part.split(":").map((s) => s.trim());
  return name ? [[name, type]] : [];
}));
/** Source, not a text. */
class Code { constructor(readonly text: string) {} }
function specOf(m: Model, t: Table, f: Field): unknown {
  if (f.kind === "code") return new Code(f.text ?? "undefined");
  if (f.kind === "ref") return refText(m, f);
  if (f.key) return `{${placeholderOf(t, f)}}`;
  if (f.kind === "choice") return (f.options ?? []).map((o) => `|${o}|`);
  if (f.kind === "object") return objectOf(f.text);
  return f.kind === "custom" ? f.text : f.kind;
}
export const keyOfTable = (m: Model, t: Table) => [...t.name.split("."), ...t.fields.filter((f) => f.key).map((f) => (f.kind === "ref" ? refText(m, f) : `{${placeholderOf(t, f)}}`))];

/** What `defineKRV` takes as `tables`. */
export const tablesOf = (m: Model) => m.map((t) => {
  const indexes: Record<string, unknown> = Object.fromEntries(t.fields.filter((f) => f.index && !f.key).map((f) => [f.indexName ?? `by${f.name[0].toUpperCase()}${f.name.slice(1)}`, { fields: [f.name], ...(f.index === "unique" && { unique: true }), ...(f.stored === "&" && { using: "#" }) }]));
  for (const { name, fields, ...rest } of t.more ?? []) {
    const names = fields.map((id) => t.fields.find((f) => f.id === id)?.name);
    if (names.every((n) => n !== undefined)) indexes[name] = { fields: names, ...rest };
  }
  return {
    key: keyOfTable(m, t),
    schema: Object.fromEntries(t.fields.map((f) => [`${f.name}${f.shape}${f.stored}${f.optional ? "?" : ""}`, specOf(m, t, f)])),
    ...(Object.keys(indexes).length && { indexes }),
  };
});

export const literal = (v: unknown): string =>
  v instanceof Code ? v.text
  : Array.isArray(v) ? `[${v.map(literal).join(", ")}]`
  : v && typeof v === "object" ? `{ ${Object.entries(v).map(([k, x]) => `${/^\w+$/.test(k) ? k : JSON.stringify(k)}: ${literal(x)}`).join(", ")} }`
  : JSON.stringify(v);
/** `krv/tables.ts`. */
export const sourceOf = (m: Model, validators: string) => `import { defineKRV, type KrvDatabaseOf } from "@da/deno-krv";
${validators ? `import { validators } from "./validators.ts";\n` : ""}
export const config = defineKRV({
${validators ? "  validators,\n" : ""}  tables: [
${tablesOf(m).map((t) => `    {
      key: ${literal(t.key)},
      schema: {
${Object.entries(t.schema).map(([k, v]) => `        ${/^\w+$/.test(k) ? k : JSON.stringify(k)}: ${literal(v)},`).join("\n")}
      },
${"indexes" in t ? `      indexes: {\n${Object.entries((t as { indexes: object }).indexes).map(([k, v]) => `        ${k}: ${literal(v)},`).join("\n")}\n      },\n` : ""}    },`).join("\n")}
  ],
});

export type Db = KrvDatabaseOf<typeof config>;
`;

export const typeText = (m: Model, f: Field) => {
  const base = f.kind === "ref" ? tableById(m, f.ref)?.name ?? "?" : f.key ? "key" : f.kind === "choice" ? (f.options ?? []).join(" | ") : f.kind === "object" ? `{ ${Object.keys(objectOf(f.text)).join(", ")} }` : f.kind === "custom" || f.kind === "code" ? f.text! : f.kind;
  return base + f.shape;
};

const KINDS: Record<string, Kind> = { string: "string", text: "string", number: "number", int: "number", float: "number", boolean: "boolean", bool: "boolean", date: "date", bigint: "bigint", any: "unknown", unknown: "unknown" };
/** A field as someone types it: `price`, `email& email`, `status new|paid`, `userId users`. The type may be guessed from the name. */
export function parseField(text: string, m: Model, validators: string[]): Field | undefined {
  const [, name, shape = "", stored = "", optional, rest = ""] = /^\s*([A-Za-z_$][\w$]*)(\[\]|\{\})?([&*#~])?(\?)?\s*:?\s*(.*?)\s*$/.exec(text) ?? [];
  if (!name) return;
  const made = field({ name, shape: shape as Field["shape"], stored, optional: !!optional });
  const word = rest.replace(/^->\s*/, "");
  if (rest.includes("|")) return { ...made, kind: "choice", options: rest.split("|").map((s) => s.trim()).filter(Boolean) };
  if (/^\{/.test(rest)) return { ...made, kind: "object", text: rest };
  if (KINDS[word.toLowerCase()]) return { ...made, kind: KINDS[word.toLowerCase()] };
  if (validators.some((v) => v.split("(")[0] === word.split("(")[0])) return { ...made, kind: "custom", text: word };
  const wanted = (word || (/^(\w+)Id$/.exec(name)?.[1] ?? "")).toLowerCase();
  const to = wanted && m.find((t) => t.name.toLowerCase() === wanted || singular(t.name).toLowerCase() === wanted);
  if (to) return { ...made, kind: "ref", ref: to.id };
  if (word) return;
  if (/^(is|has|can)[A-Z]|^(active|open|done|visible|enabled|published)$/.test(name)) return { ...made, kind: "boolean" };
  if (/(price|total|count|quantity|amount|age|size|year|percent|order|position|rating)$/i.test(name)) return { ...made, kind: "number" };
  return made;
}

const WIDTH = 228, HEAD = 34, ROW = 24, FOOT = 26;
export const box = { WIDTH, HEAD, ROW, FOOT, height: (t: Table) => HEAD + t.fields.length * ROW + FOOT };
export type Link = { from: Table; field: Field; to: Table };
export const links = (m: Model): Link[] => m.flatMap((from) => from.fields.flatMap((f) => {
  const to = f.kind === "ref" && tableById(m, f.ref);
  return to ? [{ from, field: f, to }] : [];
}));

/** The nearest place to a point where a table covers no other. */
export function spot(m: Model, x: number, y: number, rows = 4): { x: number; y: number } {
  const h = HEAD + rows * ROW + FOOT, gap = 20;
  const clear = (x: number, y: number) => m.every((t) => x + WIDTH + gap <= t.x || t.x + WIDTH + gap <= x || y + h + gap <= t.y || t.y + box.height(t) + gap <= y);
  for (let r = 0; r < 1600; r += 40) for (let a = 0; a < 16; a++) {
    const at = { x: Math.round((x + r * Math.cos((a * Math.PI) / 8)) / 10) * 10, y: Math.round((y + r * Math.sin((a * Math.PI) / 8)) / 10) * 10 };
    if (clear(at.x, at.y)) return at;
  }
  return { x, y };
}

/** Places the tables in columns: what others refer to is on the left, so the lines go one way. */
export function arrange(m: Model): Model {
  const all = links(m), depth = new Map<string, number>();
  const deep = (t: Table, seen: string[] = []): number => {
    if (depth.has(t.id)) return depth.get(t.id)!;
    const next = all.filter((l) => l.from === t && l.to !== t && !seen.includes(l.to.id)).map((l) => deep(l.to, [...seen, t.id]) + 1);
    const n = Math.max(0, ...next);
    depth.set(t.id, n);
    return n;
  };
  m.forEach((t) => deep(t));
  const alone = (t: Table) => !all.some((l) => l.from === t || l.to === t);
  const columns: Table[][] = [];
  for (const t of m.filter((t) => !alone(t))) (columns[depth.get(t.id)!] ??= []).push(t);
  const place = new Map<string, { x: number; y: number }>();
  const tall = Math.max(0, ...columns.map((c) => c.reduce((h, t) => h + box.height(t) + 40, -40)));
  columns.forEach((column, i) => {
    const middle = (t: Table) => { const ys = all.filter((l) => l.from === t && place.has(l.to.id)).map((l) => place.get(l.to.id)!.y); return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0; };
    if (i) column.sort((a, b) => middle(a) - middle(b));
    let y = (tall - column.reduce((h, t) => h + box.height(t) + 40, -40)) / 2;
    for (const t of column) {
      place.set(t.id, { x: i * (WIDTH + 110), y });
      y += box.height(t) + 40;
    }
  });
  let y = 0;
  for (const t of m.filter(alone)) {
    place.set(t.id, { x: columns.length * (WIDTH + 110), y });
    y += box.height(t) + 40;
  }
  return m.map((t) => ({ ...t, ...place.get(t.id)! }));
}

// What changed between two models, and the migration that takes the rows along.

export type Ask = { why: string; field: Field; optional: boolean };
export type Step = {
  id: string;
  sign: "+" | "-" | "~";
  text: string;
  /** The table, by its new name, and the one its rows are in now. */
  table: string;
  rowsOf?: string;
  /** Rows that need an answer are those where this field is missing, or has a value that does not fit. */
  ask?: Ask & { old?: Field };
  loses?: boolean;
  code?: (answer: string) => string[];
};

/** How a typed answer is written in the migration. */
export function answerCode(f: Field, answer: string): string {
  if (answer === "" && f.optional) return "undefined";
  const one = f.kind === "number" ? String(Number(answer) || 0) : f.kind === "bigint" ? `${parseInt(answer) || 0}n` : f.kind === "boolean" ? String(answer === "true") : f.kind === "date" ? (answer ? `new Date(${JSON.stringify(answer)})` : "new Date()")
    : f.kind === "object" ? answer || "{}" : f.kind === "custom" && answer.trim() !== "" && !Number.isNaN(Number(answer)) ? answer.trim() : JSON.stringify(answer);
  return f.shape === "[]" ? (answer ? `[${one}]` : "[]") : f.shape === "{}" ? "{}" : one;
}
export const firstAnswer = (f: Field) => (f.shape ? "" : f.kind === "number" ? "0" : f.kind === "boolean" ? "false" : f.kind === "choice" ? f.options?.[0] ?? "" : f.kind === "object" ? literal(Object.fromEntries(Object.entries(objectOf(f.text)).map(([k, t]) => [k, t === "number" ? 0 : t === "boolean" ? false : ""]))) : "");

/** A test in the migration for a value that fits, or nothing when all do. */
const fits = (m: Model, f: Field, v: string): string => {
  if (f.kind === "choice") return `${JSON.stringify(f.options)}.includes(${v})`;
  if (f.kind === "ref") return `(await db.raw.get([${tableById(m, f.ref)!.name.split(".").map((p) => JSON.stringify(p)).join(", ")}, ${v}])).value`;
  if (f.kind === "number") return `!Number.isNaN(${v})`;
  return "";
};

const said = (m: Model, f: Field) => `${typeText(m, f)}${f.optional ? ", optional" : ""}`;
const PROTECTED: Record<string, string> = { "&": "encrypted", "*": "hashed as a password", "#": "hashed", "~": "lowercase", "": "as it is" };

export function diff(old: Model, now: Model): Step[] {
  const steps: Step[] = [];
  for (const t of old) if (!tableById(now, t.id)) steps.push({ id: t.id, sign: "-", text: `Delete the table ${t.name} with its rows`, table: t.name, rowsOf: t.name, loses: true });
  for (const t of now) {
    const was = tableById(old, t.id);
    if (!was) {
      const refs = t.fields.filter((f) => f.kind === "ref").map((f) => tableById(now, f.ref)!.name);
      steps.push({ id: t.id, sign: "+", text: `Create the table ${t.name}${refs.length ? `, which refers to ${refs.join(" and ")}` : ""}`, table: t.name });
      continue;
    }
    const at = { table: t.name, rowsOf: was.name };
    if (was.name !== t.name) steps.push({ id: t.id, sign: "~", text: `Rename the table ${was.name} to ${t.name}`, ...at });
    for (const f of was.fields) if (!t.fields.some((x) => x.id === f.id)) steps.push({ id: f.id, sign: "-", text: `Delete ${t.name}.${f.name}`, ...at, loses: true, code: () => [`delete row.${f.name};`] });
    for (const f of t.fields) {
      const o = was.fields.find((x) => x.id === f.id), row = `row.${f.name}`, name = `${t.name}.${f.name}`;
      const protect = f.stored ? [`${row} = await db.transforms["${f.stored}"].save(${row});`] : [];
      if (!o) {
        const what = f.kind === "ref" ? `Relate ${t.name} to ${tableById(now, f.ref)!.name}, by ${f.name}` : `Add ${name}: ${said(now, f)}`;
        steps.push({ id: f.id, sign: "+", text: what, ...at, ...(!f.optional && { ask: { why: "What the rows that exist get", field: f, optional: false }, code: (a) => [`${row} = ${answerCode(f, a)};`, ...protect] }) });
        continue;
      }
      const code: string[] = [], notes: string[] = [];
      let ask: Step["ask"];
      if (o.name !== f.name) {
        notes.push(`Rename ${t.name}.${o.name} to ${f.name}`);
        code.push(`${row} = row.${o.name};`, `delete row.${o.name};`);
      }
      const retyped = o.kind !== f.kind || o.shape !== f.shape || o.ref !== f.ref || (o.text ?? "") !== (f.text ?? "") || (o.options ?? []).join("|") !== (f.options ?? []).join("|");
      const restored = o.stored !== f.stored;
      if (restored && o.stored === "&") code.push(`if (${row} !== undefined) ${row} = await db.transforms["&"].load(${row});`);
      const lost = restored && /[*#]/.test(o.stored);
      if (lost) code.push(`delete ${row}; // a hash cannot be turned back`);
      const fallback: ((a: string) => string)[] = [];
      if (retyped) {
        const wider = f.kind === "choice" && o.kind === "choice" && f.shape === o.shape && o.options!.every((x) => f.options!.includes(x));
        notes.push(f.kind === "ref" ? `Relate ${t.name} to ${tableById(now, f.ref)!.name}, by ${f.name}` : f.kind === "choice" && o.kind === "choice" ? `Change the choices of ${name} to ${f.options!.join(", ")}` : `Change ${name} from ${typeText(old, o)} to ${typeText(now, f)}`);
        if (f.shape === "[]" && !o.shape) code.push(`if (${row} !== undefined) ${row} = [${row}];`);
        else if (o.shape === "[]" && !f.shape) code.push(`${row} = ${row}?.[0];`);
        else if (f.kind === "number" && o.kind !== "number") code.push(`if (${row} !== undefined) ${row} = Number(${row});`);
        else if (f.kind === "string" && !["string", "choice", "ref"].includes(o.kind)) code.push(`if (${row} !== undefined) ${row} = ${o.kind === "object" ? "JSON.stringify" : "String"}(${row});`);
        else if (f.kind === "boolean" && o.kind !== "boolean") code.push(`if (${row} !== undefined) ${row} = [true, "true", "yes", 1].includes(${row});`);
        const test = f.shape || wider ? "" : fits(now, f, row);
        if (test) {
          ask = { why: "Where the value does not fit", field: f, optional: f.optional, old: o };
          fallback.push((a) => `if (${row} !== undefined && !${test}) ${row} = ${answerCode(f, a)};`);
        }
      }
      if (lost) ask = { why: "A hash cannot be turned back, so every row gets", field: f, optional: f.optional, old: o };
      if (o.optional !== f.optional) {
        notes.push(f.optional ? `Make ${name} optional` : `Make ${name} required`);
        if (!f.optional) ask ??= { why: "What the rows without it get", field: f, optional: false, old: o };
      }
      if ((lost || o.optional) && !f.optional) fallback.push((a) => `${row} ??= ${answerCode(f, a)};`);
      if (restored) {
        notes.push(`Keep ${name} ${PROTECTED[f.stored]}`);
        if (f.stored) fallback.push(() => `if (${row} !== undefined) ${row} = await db.transforms["${f.stored}"].save(${row});`);
      }
      if (o.index !== f.index && !f.key) notes.push(f.index === "unique" ? `Allow each ${name} only once` : f.index ? `Index ${name}` : `Remove the index of ${name}`);
      if (notes.length) steps.push({ id: f.id, sign: "~", text: notes.join(". "), ...at, ask, loses: lost, code: code.length || fallback.length ? (a) => [...code, ...fallback.map((x) => x(a))] : undefined });
    }
  }
  return steps;
}

/** The migration, or nothing when the rows can stay as they are. */
export function migrationOf(old: Model, now: Model, steps: Step[], answers: Record<string, string>): string {
  const parts: string[] = [];
  const path = (name: string) => `[${name.split(".").map((p) => JSON.stringify(p)).join(", ")}]`;
  const keep = (key: string) => `await db.raw.set(${key}, row, row.expireAt ? { expireIn: row.expireAt - Date.now() } : {});`;
  for (const t of old) {
    const next = tableById(now, t.id), size = keyOfTable(old, t).length, single = !t.fields.some((f) => f.key);
    const code = steps.flatMap((s) => (next && s.table === next.name && s.code ? s.code(answers[s.id] ?? (s.ask ? firstAnswer(s.ask.field) : "")) : []));
    const moved = next && next.name !== t.name;
    if (next && !code.length && !moved) continue;
    const target = moved ? `[...${path(next.name)}, ...key.slice(${t.name.split(".").length})]` : "key";
    const body = next ? [...code, ...(moved ? ["await db.raw.delete(key);"] : []), keep(target)] : ["await db.raw.delete(key);"];
    if (single) parts.push(`    // ${t.name}
    {
      const key = ${path(t.name)};
      const row = (await db.raw.get<Row>(key)).value;
      if (row) {
${body.map((l) => `        ${l}`).join("\n")}
      }
    }`);
    else parts.push(`    // ${t.name}
    for await (const { key, value: row } of db.raw.list<Row>({ prefix: ${path(t.name)} })) {
      if (key.length !== ${size}) continue;
${body.map((l) => `      ${l}`).join("\n")}
    }`);
  }
  if (!parts.length) return "";
  return `import type { KrvMigration } from "@da/deno-krv";

type Row = Record<string, any>;

export default {
  url: import.meta.url,
  up: async (db) => {
${parts.join("\n")}
  },
} satisfies KrvMigration;
`;
}

export const nameOf = (steps: Step[]) => {
  const s = steps.find((s) => s.code || s.sign === "-") ?? steps[0];
  return (s?.text ?? "change").replace(/[.,:](\s.*)?$/, "").toLowerCase().replace(/\b(the|table|with|its|rows)\b/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
};

/** Tables to start from. */
export const STARTERS: Record<string, () => Model> = {
  "Users and sessions": () => {
    const users = newTable("users", 0, 0, [field({ name: "name" }), field({ name: "email", kind: "custom", text: "email", stored: "&", index: "unique" }), field({ name: "password", stored: "*" })]);
    return [users, newTable("sessions", 340, 0, [field({ name: "userId", kind: "ref", ref: users.id }), field({ name: "device" })])];
  },
  Blog: () => {
    const authors = newTable("authors", 0, 0, [field({ name: "name" })]);
    const posts = newTable("posts", 340, 0, [field({ name: "authorId", kind: "ref", ref: authors.id }), field({ name: "title" }), field({ name: "body" }), field({ name: "tags", shape: "[]" }), field({ name: "published", kind: "boolean" })]);
    return [authors, posts, newTable("comments", 680, 0, [field({ name: "postId", kind: "ref", ref: posts.id }), field({ name: "text" })])];
  },
  Tasks: () => {
    const projects = newTable("projects", 0, 0, [field({ name: "name" })]);
    return [projects, newTable("tasks", 340, 0, [field({ name: "projectId", kind: "ref", ref: projects.id }), field({ name: "title" }), field({ name: "status", kind: "choice", options: ["todo", "doing", "done"], index: "index" }), field({ name: "due", kind: "date", optional: true })])];
  },
};
