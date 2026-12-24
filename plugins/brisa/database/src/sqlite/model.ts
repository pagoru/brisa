/** The tables as the diagram draws them, how they read in SQL, and the migration between two of them. */
import { indexName, mentions, swap } from "./sql";

export type Kind = "text" | "integer" | "real" | "boolean" | "date" | "choice" | "json" | "blob" | "any" | "ref";
export type OnDelete = "" | "CASCADE" | "SET NULL" | "RESTRICT";
export type Field = {
  id: string;
  name: string;
  kind: Kind;
  /** Its type as the table was made, when Brisa would write another one. */
  declared?: string;
  options?: string[];
  /** The table it refers to, by its id. */
  ref?: string;
  onDelete: OnDelete;
  optional: boolean;
  key: boolean;
  /** As SQL. */
  default?: string;
  /** What it must be, as SQL. */
  check?: string;
  /** Worked out from others. */
  generated?: boolean;
  /** The number of a deleted row is never given again. */
  auto?: boolean;
  index: "" | "index" | "unique";
  indexName?: string;
  /** How its texts are compared. */
  collate?: string;
  /** What a new key of the other table does here. Nothing, unless it was written. */
  onUpdate?: string;
  /** Unique by the table's own text, so there is no index to delete. */
  inline?: boolean;
};
export type Table = {
  id: string;
  name: string;
  fields: Field[];
  x: number;
  y: number;
  /** Each column only takes its own type. */
  strict: boolean;
  /** Indexes that the diagram does not show, such as those of several columns, as they were written. */
  more: string[];
  /** What the table asks of several columns, as it was written. */
  rest: string[];
  withoutRowid?: boolean;
  /** What of it the diagram cannot write again. It can only change in ways that keep the table. */
  fixed?: string;
  /** Made by a module, so nothing about it changes here. */
  module?: boolean;
};
export type Model = Table[];
export type View = { name: string; sql: string };
/** Code of the database that runs when a table changes. */
export type Trigger = View & { table: string };

export const uid = () => crypto.randomUUID().slice(0, 8);
export const singular = (name: string) => name.replace(/ies$/, "y").replace(/(ss|us)$/, "$1 ").replace(/s$/, "").trim();
export const field = (part: Partial<Field> & { name: string }): Field => ({ id: uid(), kind: "text", optional: false, key: false, index: "", onDelete: "", ...part });
export const newTable = (name: string, x: number, y: number, fields: Field[] = []): Table => ({ id: uid(), name, x, y, strict: true, more: [], rest: [], fields: [field({ name: "id", kind: "integer", key: true }), ...fields] });
export const tableById = (m: Model, id?: string) => m.find((t) => t.id === id);
/** `user_id`, or `coupon_code` where the key is another one. */
export const refName = (t: Table) => `${singular(t.name)}_${keyField(t)?.name ?? "id"}`;
/** The one column that others can refer to. None when the key has several. */
export const keyField = (t?: Table) => { const all = t?.fields.filter((f) => f.key) ?? []; return all.length === 1 ? all[0] : undefined; };

const WORDS = new Set("add all alter and as asc autoincrement between by cascade case check collate commit constraint create cross current default delete desc distinct drop else end escape except exists foreign from full group having in index inner insert intersect into is join key left like limit match natural no not null of offset on or order outer primary references right rollback row rows select set table then to transaction trigger union unique update using values view when where window with".split(" "));
/** A name in SQL, in quotes only when it needs them. */
export const q = (name: string) => (/^[a-z_]\w*$/i.test(name) && !WORDS.has(name.toLowerCase()) ? name : `"${name.replaceAll('"', '""')}"`);
export const lit = (text: string) => `'${text.replaceAll("'", "''")}'`;

/** A reference holds what the key of the other table holds. */
const typeOf = (m: Model, f: Field, seen = 0): string => {
  if (f.declared !== undefined) return f.declared;
  if (f.kind === "ref") { const key = keyField(tableById(m, f.ref)); return key && seen < 9 ? typeOf(m, key, seen + 1) : "INTEGER"; }
  return { text: "TEXT", integer: "INTEGER", real: "REAL", boolean: "INTEGER", date: "TEXT", choice: "TEXT", json: "TEXT", blob: "BLOB", any: "ANY" }[f.kind];
};
const isNumber = (m: Model, f: Field) => /INT|REAL|NUM|DEC|FLOA|DOUB/i.test(typeOf(m, f));
/** What the kind itself asks of a value. */
export const kindCheck = (f: Field) => {
  const n = q(f.name);
  return f.kind === "boolean" && f.declared === undefined ? `${n} IN (0, 1)` : f.kind === "choice" ? `${n} IN (${(f.options ?? []).map(lit).join(", ")})` : f.kind === "json" ? `json_valid(${n})` : f.kind === "date" && f.declared === undefined ? `${n} IS datetime(${n})` : "";
};

/** One column, as `CREATE TABLE` and `ADD COLUMN` take it. */
export function columnSql(m: Model, t: Table, f: Field) {
  const only = keyField(t) === f, to = f.kind === "ref" && tableById(m, f.ref), key = to && keyField(to);
  const row = only && /^INTEGER$/i.test(typeOf(m, f));
  return [
    q(f.name), typeOf(m, f), only && (f.auto ? "PRIMARY KEY AUTOINCREMENT" : "PRIMARY KEY"), !row && !f.optional && "NOT NULL", f.inline && f.index === "unique" && "UNIQUE", f.collate && `COLLATE ${f.collate}`,
    f.default && `DEFAULT ${f.default}`, ...[kindCheck(f), f.check].map((c) => c && `CHECK (${c})`),
    to && key && `REFERENCES ${q(to.name)} (${q(key.name)})${f.onUpdate ? ` ON UPDATE ${f.onUpdate}` : ""}${f.onDelete ? ` ON DELETE ${f.onDelete}` : ""}`,
  ].filter(Boolean).join(" ");
}
const indexNameOf = (t: Table, f: Field) => f.indexName ?? `${t.name}_${f.name}`;
const indexSql = (t: Table, f: Field) => `CREATE ${f.index === "unique" ? "UNIQUE " : ""}INDEX ${q(indexNameOf(t, f))} ON ${q(t.name)} (${q(f.name)});`;
const indexesOf = (t: Table) => [...t.fields.filter((f) => f.index && !f.inline).map((f) => indexSql(t, f)), ...t.more.map((s) => `${s};`)];
const createSql = (m: Model, t: Table, name = t.name) => {
  const keys = t.fields.filter((f) => f.key);
  return `CREATE TABLE ${q(name)} (\n${[...t.fields.map((f) => columnSql(m, t, f)), ...(keys.length > 1 ? [`PRIMARY KEY (${keys.map((f) => q(f.name)).join(", ")})`] : []), ...t.rest].map((l) => `  ${l}`).join(",\n")}\n)${[t.strict && " STRICT", t.withoutRowid && " WITHOUT ROWID"].filter(Boolean).join(",")};`;
};
export const tableSql = (m: Model, t: Table) => [createSql(m, t), ...indexesOf(t)].join("\n");
/** What refers to a table comes after it. */
export const inOrder = (m: Model) => {
  const done: Table[] = [], left = [...m];
  while (left.length) done.push(...left.splice(Math.max(0, left.findIndex((t) => t.fields.every((f) => f.kind !== "ref" || f.ref === t.id || !left.some((x) => x.id === f.ref)))), 1));
  return done;
};
/** All of it, for an empty database. */
export const schemaSql = (m: Model, views: View[], triggers: Trigger[] = []) => [...inOrder(m).map((t) => tableSql(m, t)), ...[...views, ...triggers].map((v) => `${v.sql};`)].join("\n\n") + "\n";

export const typeText = (m: Model, f: Field) => f.kind === "ref" ? tableById(m, f.ref)?.name ?? "?" : f.kind === "choice" ? (f.options ?? []).join(" | ") : f.key && f.kind === "integer" ? "key" : f.kind;

/** What someone types as a value, as SQL. */
export function sqlOf(m: Model, f: Field, text: string) {
  const t = text.trim();
  if (!t) return undefined;
  if (/^(null|current_\w+)$/i.test(t)) return t.toUpperCase();
  if (/^\(.*\)$|^'.*'$/s.test(t)) return t;
  if (f.kind === "boolean") return /^(1|true|yes)$/i.test(t) ? "1" : "0";
  return isNumber(m, f) && !Number.isNaN(Number(t)) ? String(Number(t)) : lit(t);
}
/** A default as someone would type it. */
export const defaultText = (f: Field) => (f.default === undefined ? "" : f.kind === "boolean" ? (f.default === "1" ? "true" : "false") : /^'.*'$/s.test(f.default) ? f.default.slice(1, -1).replaceAll("''", "'") : f.default);

const KINDS: Record<string, Kind> = { text: "text", string: "text", varchar: "text", int: "integer", integer: "integer", number: "integer", bigint: "integer", real: "real", float: "real", double: "real", decimal: "real", bool: "boolean", boolean: "boolean", date: "date", datetime: "date", timestamp: "date", json: "json", blob: "blob", bytes: "blob", any: "any" };
/** A column as someone types it: `price real`, `status new|paid`, `user_id`, `stock int = 0`. The type may be guessed from the name. */
export function parseField(text: string, m: Model): Field | undefined {
  const [, name, optional, rest = "", value] = /^\s*([A-Za-z_]\w*)(\?)?\s*:?\s*([^=]*?)\s*(?:=\s*(.*?)\s*)?$/.exec(text) ?? [];
  if (!name) return;
  const done = (part: Partial<Field>): Field => { const f = field({ name, optional: !!optional, ...part }); return value ? { ...f, default: sqlOf(m, f, value) } : f; };
  const refer = (t: Table) => done({ kind: "ref", ref: t.id, index: "index", onDelete: optional ? "SET NULL" : "CASCADE" });
  if (rest.includes("|")) return done({ kind: "choice", options: rest.split("|").map((s) => s.trim()).filter(Boolean) });
  if (KINDS[rest.toLowerCase()]) return done({ kind: KINDS[rest.toLowerCase()] });
  const wanted = (rest.replace(/^->\s*/, "") || (/^(\w+?)_?[Ii]d$/.exec(name)?.[1] ?? "")).toLowerCase();
  const to = (!rest && m.find((t) => keyField(t) && refName(t) === name)) || wanted && m.find((t) => keyField(t) && (t.name.toLowerCase() === wanted || singular(t.name).toLowerCase() === wanted));
  if (to) return refer(to);
  if (rest) return;
  if (/^(is|has|can)_|^(active|open|done|visible|enabled|published)$/.test(name)) return done({ kind: "boolean" });
  if (/_(at|on)$|^(date|due)$/.test(name)) return done({ kind: "date", ...(name === "created_at" && !value && { default: "CURRENT_TIMESTAMP" }) });
  if (/(price|total|amount|percent|weight)$/.test(name)) return done({ kind: "real" });
  if (/(count|quantity|age|size|year|position|rating|stock|stars)$/.test(name)) return done({ kind: "integer" });
  return done({});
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
  ask?: Ask;
  /** The rows that need an answer, as SQL on the table as it is now. */
  bad?: string;
  /** The value that does not fit. */
  value?: string;
  loses?: boolean;
};

export const firstAnswer = (f: Field) => (f.kind === "integer" || f.kind === "real" ? "0" : f.kind === "boolean" ? "false" : f.kind === "choice" ? f.options?.[0] ?? "" : f.kind === "json" ? "{}" : f.kind === "date" ? "CURRENT_TIMESTAMP" : "");
/** How a typed answer is written in the migration. */
const answerSql = (m: Model, f: Field, answer: string) => (answer === "" && f.optional ? "NULL" : f.kind === "ref" || answer !== "" ? sqlOf(m, f, answer) ?? "NULL" : "''");

/** An old value as the new type holds it. */
function converted(m: Model, o: Field, f: Field, v: string) {
  if (o.kind === f.kind && o.ref === f.ref) return v;
  if (f.kind === "boolean") return `${v} IN (1, '1', 'true', 'yes')`;
  if (f.kind === "date") return `datetime(${v})`;
  if (f.kind === "json") return `CASE WHEN json_valid(${v}) THEN ${v} ELSE json_quote(${v}) END`;
  if (f.kind === "any" || f.kind === "blob") return v;
  const type = isNumber(m, f) ? (/INT/i.test(typeOf(m, f)) ? "INTEGER" : "REAL") : "TEXT", was = ["integer", "boolean"].includes(o.kind) ? "INTEGER" : o.kind === "real" ? "REAL" : "TEXT";
  return type === was ? v : `CAST(${v} AS ${type})`;
}
/** Whether an old value does not fit, as SQL. Nothing when all do. */
function unfit(m: Model, o: Field, f: Field, v: string) {
  const tests: string[] = [];
  if (f.kind === "choice" && !(o.kind === "choice" && o.options!.every((x) => f.options!.includes(x)))) tests.push(`${v} NOT IN (${f.options!.map(lit).join(", ")})`);
  if (f.kind === "ref" && (o.kind !== "ref" || o.ref !== f.ref)) { const to = tableById(m, f.ref)!; tests.push(`${v} NOT IN (SELECT ${q(keyField(to)!.name)} FROM ${q(to.name)})`); }
  if ((f.kind === "integer" || f.kind === "real") && ["text", "choice", "json", "any", "date"].includes(o.kind)) tests.push(`${v} = '' OR ${v} GLOB '*[^0-9.-]*'`);
  if (f.kind === "date" && o.kind !== "date") tests.push(`datetime(${v}) IS NULL`);
  if (f.check && f.check !== named(o.check, o.name, f.name) && !/\(\s*SELECT/i.test(f.check)) tests.push(`NOT (${swap(f.check, f.name, v)})`);
  const fits = tests.map((t) => `(${t})`).join(" OR ");
  if (f.optional || !o.optional) return fits && `${v} IS NOT NULL AND (${fits})`;
  return `${v} IS NULL${fits && ` OR ${fits}`}`;
}
const inKind = (m: Model, f: Field) => `${typeText(m, f)}${f.optional ? ", optional" : ""}`;
const named = (check: string | undefined, from: string, to: string) => (from === to || !check ? check : swap(check, from, q(to)));
/** The same column by another name: what it must be names it too. */
export const rename = (f: Field, name: string): Field => ({ ...f, name, check: named(f.check, f.name, name) });
/** The names that changed go through what was written with them. An index or a rule of a column that is gone goes too. */
export function follow(old: Model, now: Model): Model {
  return now.map((t) => {
    const was = tableById(old, t.id);
    if (!was || (!t.more.length && !t.rest.length)) return t;
    const gone = was.fields.filter((o) => !t.fields.some((f) => f.id === o.id)), renamed = was.fields.flatMap((o) => { const f = t.fields.find((f) => f.id === o.id); return f && f.name !== o.name ? [[o.name, q(f.name)]] : []; });
    const next = (text: string) => renamed.reduce((s, [from, to]) => swap(s, from, to), text), kept = (all: string[]) => all.filter((s) => !gone.some((o) => mentions(s, o.name)));
    const more = kept(t.more).map((s) => { const to = next(s); return was.name === t.name ? to : swap(to, was.name, q(t.name)); }), rest = kept(t.rest).map(next);
    return more.join() === t.more.join() && rest.join() === t.rest.join() ? t : { ...t, more, rest };
  });
}
const sameType = (o: Field, f: Field) => o.kind === f.kind && o.ref === f.ref && (o.options ?? []).join("|") === (f.options ?? []).join("|");
const DELETES: Record<OnDelete, string> = { "": "stops the delete", RESTRICT: "stops the delete", CASCADE: "deletes them too", "SET NULL": "leaves it empty" };

const goneIndexes = (was: Table, t: Table) => { const left = t.more.map(indexName); return was.more.map(indexName).filter((n) => !left.includes(n)); };
/** Whether SQLite can change a table as it is. If not, it is made again and its rows are copied. */
export const inPlace = (was: Table, t: Table) => was.strict === t.strict && was.rest.length === t.rest.length
  && was.fields.every((o) => t.fields.some((f) => f.id === o.id) || (!o.key && o.kind !== "ref" && !o.inline))
  && t.fields.every((f) => {
    const o = was.fields.find((x) => x.id === f.id);
    return o
      ? sameType(o, f) && o.key === f.key && o.optional === f.optional && o.default === f.default && o.collate === f.collate && named(o.check, o.name, f.name) === f.check && o.onDelete === f.onDelete && !((o.inline || f.inline) && o.index !== f.index)
      : !f.key && (f.optional || f.default !== undefined) && !/^(\(|CURRENT)/.test(f.default ?? "") && !(f.kind === "ref" && f.default);
  });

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
    if (was.strict !== t.strict) steps.push({ id: `${t.id}:strict`, sign: "~", text: t.strict ? `Check the types of ${t.name}` : `Take any type in ${t.name}`, ...at });
    for (const f of was.fields) if (!t.fields.some((x) => x.id === f.id)) steps.push({ id: f.id, sign: "-", text: `Delete ${t.name}.${f.name}`, ...at, loses: true });
    const lost = [...goneIndexes(was, t).map((n) => `the index ${n}`), ...(was.rest.length > t.rest.length ? ["what the table asked of it and others"] : [])];
    if (lost.length) steps.push({ id: `${t.id}:more`, sign: "-", text: `Delete ${lost.join(" and ")}, of ${t.name}`, ...at });
    for (const f of t.fields) {
      const o = was.fields.find((x) => x.id === f.id), name = `${t.name}.${f.name}`;
      if (!o) {
        const what = f.kind === "ref" ? `Relate ${t.name} to ${tableById(now, f.ref)!.name}, by ${f.name}` : `Add ${name}: ${inKind(now, f)}${f.default ? `, ${defaultText(f)} by default` : ""}`;
        steps.push({ id: f.id, sign: "+", text: what, ...at, ...(!f.optional && f.default === undefined && { ask: { why: "What the rows that exist get", field: f, optional: false }, bad: "1" }) });
        continue;
      }
      const notes: string[] = [], v = q(o.name), bad = unfit(now, o, f, v);
      if (o.name !== f.name) notes.push(`Rename ${t.name}.${o.name} to ${f.name}`);
      if (!sameType(o, f)) notes.push(f.kind === "ref" ? `Relate ${t.name} to ${tableById(now, f.ref)!.name}, by ${f.name}` : f.kind === "choice" && o.kind === "choice" ? `Change the choices of ${name} to ${f.options!.join(", ")}` : `Change ${name} from ${typeText(old, o)} to ${typeText(now, f)}`);
      if (o.optional !== f.optional) notes.push(f.optional ? `Make ${name} optional` : `Make ${name} required`);
      if (o.default !== f.default) notes.push(f.default === undefined ? `Remove the default of ${name}` : `Make ${defaultText(f)} the default of ${name}`);
      if (named(o.check, o.name, f.name) !== f.check) notes.push(f.check ? `Only take ${name} where ${f.check}` : `Take any ${name}`);
      if (f.kind === "ref" && o.kind === "ref" && o.onDelete !== f.onDelete) notes.push(`Deleting a row of ${tableById(now, f.ref)!.name} ${DELETES[f.onDelete]}, for ${name}`);
      if (o.index !== f.index) notes.push(f.index === "unique" ? `Allow each ${name} only once` : f.index ? `Index ${name}` : `Remove the index of ${name}`);
      if (o.key !== f.key) notes.push(f.key ? `Add ${name} to the key` : `Take ${name} out of the key`);
      if (o.collate !== f.collate) notes.push(`Compare ${name} ${f.collate ? `by ${f.collate}` : "as it is"}`);
      if (!notes.length) continue;
      const missing = o.optional && !f.optional, wrong = bad && bad !== `${v} IS NULL`;
      steps.push({ id: f.id, sign: "~", text: notes.join(". "), ...at, ...(bad && { bad, value: v, ask: { why: wrong ? (missing ? "Empty, or a value that does not fit" : "Where the value does not fit") : "What the rows without it get", field: f, optional: f.optional } }) });
    }
  }
  return steps;
}

/** The migration: plain SQL, which the runner puts in a transaction with the foreign keys off. */
export function migrationOf(old: Model, now: Model, steps: Step[], answers: Record<string, string>, views: View[] = [], triggers: Trigger[] = []): string {
  const parts: string[] = [], late: { kind: string; sql: string }[] = [];
  const answer = (f: Field) => { const s = steps.find((s) => s.id === f.id); return answerSql(now, f, answers[f.id] ?? (s?.ask && !s.ask.optional ? firstAnswer(f) : "")); };
  /** What reads the tables, as SQLite has it once the names changed. */
  let shown = [...views.map((v) => ({ ...v, kind: "VIEW" })), ...triggers.map((v) => ({ ...v, kind: "TRIGGER" }))];
  const renamed = (from: string, to: string) => { shown = shown.map((v) => ({ ...v, sql: swap(v.sql, from, q(to)) })); };
  // Names first, so that what comes after only has the new ones. SQLite follows them in references and views.
  for (const t of now) {
    const was = tableById(old, t.id);
    if (!was) continue;
    const lines: string[] = [];
    if (was.name !== t.name) lines.push(`ALTER TABLE ${q(was.name)} RENAME TO ${q(t.name)};`), renamed(was.name, t.name);
    for (const f of t.fields) { const o = was.fields.find((x) => x.id === f.id); if (o && o.name !== f.name) lines.push(`ALTER TABLE ${q(t.name)} RENAME COLUMN ${q(o.name)} TO ${q(f.name)};`), renamed(o.name, f.name); }
    if (lines.length) parts.push(lines.join("\n"));
  }
  for (const t of inOrder(now)) if (!tableById(old, t.id)) parts.push(tableSql(now, t));
  for (const t of now) {
    const was = tableById(old, t.id);
    if (!was) continue;
    const pairs = t.fields.map((f) => ({ f, o: was.fields.find((x) => x.id === f.id) })), gone = was.fields.filter((o) => !t.fields.some((f) => f.id === o.id));
    const lines: string[] = [];
    if (inPlace(was, t)) {
      for (const n of goneIndexes(was, t)) lines.push(`DROP INDEX ${q(n)};`);
      for (const o of gone) { if (o.index) lines.push(`DROP INDEX ${q(indexNameOf(was, o))};`); lines.push(`ALTER TABLE ${q(t.name)} DROP COLUMN ${q(o.name)};`); }
      for (const { f, o } of pairs) {
        if (!o) { lines.push(`ALTER TABLE ${q(t.name)} ADD COLUMN ${columnSql(now, t, f)};`); if (f.index) lines.push(indexSql(t, f)); continue; }
        if (o.index === f.index) continue;
        if (o.index) lines.push(`DROP INDEX ${q(indexNameOf(was, o))};`);
        if (f.index) lines.push(indexSql(t, f));
      }
    } else {
      let into = `${t.name}_new`;
      while ([...old, ...now].some((x) => x.name === into)) into += "_";
      const cells = pairs.flatMap(({ f, o }) => {
        if (!o) return f.optional || f.default !== undefined ? [] : [{ name: q(f.name), value: answer(f) }];
        const v = q(f.name), bad = unfit(now, rename(o, f.name), f, v), to = converted(now, o, f, v);
        return [{ name: v, value: !bad ? to : bad === `${v} IS NULL` ? `coalesce(${to}, ${answer(f)})` : `CASE WHEN ${bad} THEN ${answer(f)} ELSE ${to} END` }];
      });
      const reads = shown.filter((v) => mentions(v.sql, t.name));
      lines.push(`-- SQLite cannot change this in place, so ${t.name} is made again and its rows are copied.`);
      for (const v of reads) { lines.push(`DROP ${v.kind} IF EXISTS ${q(v.name)};`); late.push(v); }
      shown = shown.filter((v) => !reads.includes(v));
      lines.push(createSql(now, t, into), `INSERT INTO ${q(into)} (${cells.map((c) => c.name).join(", ")})\nSELECT\n${cells.map((c) => `  ${c.value}`).join(",\n")}\nFROM ${q(t.name)};`, ...(t.fields.some((f) => f.auto) && was.fields.some((f) => f.auto) ? [`DELETE FROM sqlite_sequence WHERE name = ${lit(into)};`, `INSERT INTO sqlite_sequence (name, seq) SELECT ${lit(into)}, seq FROM sqlite_sequence WHERE name = ${lit(t.name)};`] : []), `DROP TABLE ${q(t.name)};`, `ALTER TABLE ${q(into)} RENAME TO ${q(t.name)};`, ...indexesOf(t));
    }
    if (lines.length) parts.push(lines.join("\n"));
  }
  for (const t of old) if (!tableById(now, t.id)) parts.push(`DROP TABLE ${q(t.name)};`);
  // The views first, as a trigger may read them.
  const last = [...late].sort((a, b) => Number(a.kind === "TRIGGER") - Number(b.kind === "TRIGGER")).map((v) => `${v.sql};`);
  return [...parts, ...last].join("\n\n") + (parts.length ? "\n" : "");
}

export const nameOf = (steps: Step[]) => (steps[0]?.text ?? "change").replace(/[.,:](\s.*)?$/, "").toLowerCase().replace(/\b(the|table|with|its|rows)\b/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** Tables to start from. */
const refTo = (t: Table, part: Partial<Field> = {}) => field({ name: `${singular(t.name)}_id`, kind: "ref", ref: t.id, index: "index", onDelete: "CASCADE", ...part });
const created = () => field({ name: "created_at", kind: "date", default: "CURRENT_TIMESTAMP" });
export const STARTERS: Record<string, () => Model> = {
  "Users and sessions": () => {
    const users = newTable("users", 0, 0, [field({ name: "name" }), field({ name: "email", index: "unique" }), field({ name: "password_hash" }), created()]);
    return [users, newTable("sessions", 340, 0, [refTo(users), field({ name: "device" }), created()])];
  },
  Blog: () => {
    const authors = newTable("authors", 0, 0, [field({ name: "name" })]);
    const posts = newTable("posts", 340, 0, [refTo(authors), field({ name: "title" }), field({ name: "body" }), field({ name: "published", kind: "boolean", default: "0" }), created()]);
    return [authors, posts, newTable("comments", 680, 0, [refTo(posts), field({ name: "text" }), created()])];
  },
  Tasks: () => {
    const projects = newTable("projects", 0, 0, [field({ name: "name" })]);
    return [projects, newTable("tasks", 340, 0, [refTo(projects), field({ name: "title" }), field({ name: "status", kind: "choice", options: ["todo", "doing", "done"], default: "'todo'", index: "index" }), field({ name: "due", kind: "date", optional: true })])];
  },
};
