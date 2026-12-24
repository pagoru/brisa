/** The tables as the diagram draws them, how they read in MySQL's SQL, and the migration between two of them. */
export type Kind = "text" | "long" | "integer" | "big" | "decimal" | "real" | "boolean" | "date" | "day" | "choice" | "json" | "blob" | "ref";
export type OnDelete = "" | "CASCADE" | "SET NULL" | "RESTRICT";
export type Field = {
  id: string;
  name: string;
  kind: Kind;
  /** `80` of a VARCHAR, or `10,2` of a DECIMAL. */
  size?: string;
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
  /** MySQL gives the next number. */
  auto?: boolean;
  /** A date that is set again on each change of the row. */
  touch?: boolean;
  comment?: string;
  /** What works it out, for one that is not written by hand. */
  extra?: string;
  invisible?: boolean;
  /** Where its text is compared in another way than in the rest of its table. */
  collation?: string;
  onUpdate?: string;
  index: "" | "index" | "unique";
  /** The names that MySQL has for them, which stay when a table or column is renamed. */
  indexName?: string;
  linkName?: string;
  checkName?: string;
  /** MariaDB keeps what it must be with the column, not with the table. */
  inline?: boolean;
};
export type Table = { id: string; name: string; fields: Field[]; x: number; y: number; /** How text is compared and sorted. */ collation: string; /** What the diagram does not draw, as an index of two columns. */ more?: string[] };
export type Model = Table[];
export type View = { name: string; sql: string };

export const COLLATIONS: Record<string, string> = { "utf8mb4_0900_ai_ci": "a = A = á", "utf8mb4_0900_as_ci": "a = A, not á", "utf8mb4_0900_as_cs": "Exact, by language", "utf8mb4_bin": "Exact, by code" };
const MARIA: Record<string, string> = { "utf8mb4_unicode_ci": "a = A = á", "utf8mb4_bin": "Exact, by code" };
export const collationsOf = (maria: boolean) => (maria ? MARIA : COLLATIONS);
const USUAL = "utf8mb4_0900_ai_ci";
/** What new tables of a database take: its own, unless that one does not hold every text. */
export const usual = (own: string, maria: boolean) => (own.startsWith("utf8mb4") ? own : maria ? "utf8mb4_unicode_ci" : USUAL);

export const uid = () => crypto.randomUUID().slice(0, 8);
export const singular = (name: string) => name.replace(/ies$/, "y").replace(/(ss|us)$/, "$1 ").replace(/s$/, "").trim();
export const field = (part: Partial<Field> & { name: string }): Field => ({ id: uid(), kind: "text", optional: false, key: false, index: "", onDelete: "", ...part });
export const newTable = (name: string, x: number, y: number, fields: Field[] = [], collation = USUAL): Table => ({ id: uid(), name, x, y, collation, fields: [field({ name: "id", kind: "integer", key: true, auto: true }), ...fields] });
export const tableById = (m: Model, id?: string) => m.find((t) => t.id === id);
/** The one column that others can refer to. None when the key has several. */
export const keyField = (t?: Table) => { const all = t?.fields.filter((f) => f.key) ?? []; return all.length === 1 ? all[0] : undefined; };
/** `user_id`, or `coupon_code` where the key is another one. */
export const refName = (t: Table) => `${singular(t.name)}_${keyField(t)?.name ?? "id"}`;

const WORDS = new Set("add all alter analyze and as asc before between by call cascade case change check collate column condition constraint create cross cube current_date current_time current_timestamp database databases default delayed delete dense_rank desc describe distinct div drop each else empty except exists explain false fetch first_value for force foreign from fulltext function generated grant group grouping groups having if ignore in index inner insert intersect interval into is join json_table key keys kill lag last_value lateral lead left like limit lines load lock long loop match maxvalue mod natural not null of on optimize option or order out outer over partition percent_rank primary procedure purge range rank read recursive references regexp release rename repeat replace require restrict return revoke right rlike row row_number rows schema select set show signal sql ssl starting system table then to trigger true undo union unique unlock unsigned update usage use using values when where while window with write xor zerofill".split(" "));
/** A name in SQL, in backticks only when it needs them. */
export const q = (name: string) => (/^[a-z_]\w*$/i.test(name) && !WORDS.has(name.toLowerCase()) ? name : `\`${name.replaceAll("`", "``")}\``);
export const lit = (text: string) => `'${text.replaceAll("\\", "\\\\").replaceAll("'", "''")}'`;

/** A reference holds what the key of the other table holds. */
export const typeOf = (m: Model, f: Field, seen = 0): string => {
  if (f.declared !== undefined) return f.declared;
  if (f.kind === "ref") { const key = keyField(tableById(m, f.ref)); return key && seen < 9 ? typeOf(m, key, seen + 1) : "INT"; }
  return {
    text: `VARCHAR(${f.size ?? 255})`, long: "TEXT", integer: "INT", big: "BIGINT", decimal: `DECIMAL(${f.size ?? "10,2"})`, real: "DOUBLE", boolean: "TINYINT(1)",
    date: "DATETIME", day: "DATE", choice: `ENUM(${(f.options ?? []).map(lit).join(", ")})`, json: "JSON", blob: "LONGBLOB",
  }[f.kind];
};
const isNumber = (m: Model, f: Field) => /INT|DECIMAL|DOUBLE|FLOAT/i.test(typeOf(m, f));
/** These only take a default in parentheses. */
const wide = (m: Model, f: Field) => /TEXT|JSON|BLOB/i.test(typeOf(m, f));
const holds = (m: Model, f: Field) => m.find((t) => t.fields.some((x) => x.id === f.id));
/** A reference compares its text as the key that it refers to, or MySQL does not take it. */
const collateSql = (m: Model, f: Field) => {
  const to = f.kind === "ref" ? tableById(m, f.ref) : undefined, key = keyField(to), own = holds(m, f)?.collation;
  const wanted = f.collation ?? (key && /CHAR|TEXT|ENUM/i.test(typeOf(m, key)) ? key.collation ?? to!.collation : undefined);
  return wanted && wanted !== own && /CHAR|TEXT|ENUM|^SET/i.test(typeOf(m, f)) ? `COLLATE ${wanted}` : "";
};
const defaultSql = (m: Model, f: Field, value = f.default) => (value === undefined ? "" : wide(m, f) && !value.startsWith("(") ? `DEFAULT (${value})` : `DEFAULT ${value}`);

/** One column, as `CREATE TABLE` and `ALTER TABLE` take it. */
export const columnSql = (m: Model, f: Field, given?: string) =>
  [
    q(f.name), typeOf(m, f), collateSql(m, f), f.extra, !f.optional ? "NOT NULL" : /^TIMESTAMP/.test(typeOf(m, f)) && "NULL", defaultSql(m, f, given ?? f.default), f.touch && `ON UPDATE CURRENT_TIMESTAMP${/\(\d\)$/.exec(typeOf(m, f))?.[0] ?? ""}`,
    f.auto && f.key && "AUTO_INCREMENT", f.invisible && "INVISIBLE", f.comment && `COMMENT ${lit(f.comment)}`, f.inline && f.check && `CHECK (${f.check})`,
  ].filter(Boolean).join(" ");
const indexName = (t: Table, f: Field) => f.indexName ?? `${t.name}_${f.name}`;
const linkName = (t: Table, f: Field) => f.linkName ?? `${t.name}_${f.name}_fk`;
const checkName = (t: Table, f: Field) => f.checkName ?? `${t.name}_${f.name}_ck`;
const indexSql = (t: Table, f: Field) => `${f.index === "unique" ? "UNIQUE " : ""}KEY ${q(indexName(t, f))} (${q(f.name)})`;
const linkSql = (m: Model, t: Table, f: Field) => { const to = tableById(m, f.ref)!; return `CONSTRAINT ${q(linkName(t, f))} FOREIGN KEY (${q(f.name)}) REFERENCES ${q(to.name)} (${q(keyField(to)!.name)})${f.onDelete ? ` ON DELETE ${f.onDelete}` : ""}${f.onUpdate ? ` ON UPDATE ${f.onUpdate}` : ""}`; };
const checkSql = (t: Table, f: Field) => `CONSTRAINT ${q(checkName(t, f))} CHECK (${f.check})`;
const linked = (m: Model, f: Field) => f.kind === "ref" && !!keyField(tableById(m, f.ref));
/** `later`: relations to tables that are not there yet. */
export const tableSql = (m: Model, t: Table, later: Field[] = []) => `CREATE TABLE ${q(t.name)} (\n${[
  ...t.fields.map((f) => columnSql(m, f)),
  ...(t.fields.some((f) => f.key) ? [`PRIMARY KEY (${t.fields.filter((f) => f.key).map((f) => q(f.name)).join(", ")})`] : []),
  ...t.fields.filter((f) => f.index).map((f) => indexSql(t, f)),
  ...t.fields.filter((f) => linked(m, f) && !later.includes(f)).map((f) => linkSql(m, t, f)),
  ...t.fields.filter((f) => f.check && !f.inline).map((f) => checkSql(t, f)),
  ...(t.more ?? []).filter((l) => !l.startsWith("--")),
].map((l) => `  ${l}`).join(",\n")}\n) COLLATE ${t.collation};`;
/** What refers to a table comes after it. */
export const inOrder = (m: Model) => {
  const done: Table[] = [], left = [...m];
  while (left.length) done.push(...left.splice(Math.max(0, left.findIndex((t) => t.fields.every((f) => f.kind !== "ref" || f.ref === t.id || !left.some((x) => x.id === f.ref)))), 1));
  return done;
};
const viewSql = (v: View) => `CREATE OR REPLACE VIEW ${q(v.name)} AS\n${v.sql};`;
const creates = (m: Model, isNew: (t: Table) => boolean): Statement[] => {
  const all = inOrder(m).filter(isNew), late: Statement[] = [];
  return [...all.map((t, i): Statement => {
    const later = t.fields.filter((f) => linked(m, f) && all.slice(i + 1).some((x) => x.id === f.ref));
    for (const f of later) late.push({ sql: `ALTER TABLE ${q(t.name)}\n  ADD ${linkSql(m, t, f)};`, how: "instant", table: t.name, ids: [t.id] });
    return { sql: tableSql(m, t, later), how: "instant", table: t.name, ids: [t.id] };
  }), ...late];
};
/** All of it, for an empty database. */
export const schemaSql = (m: Model, views: View[]) => [...creates(m, () => true).map((s) => s.sql), ...views.map(viewSql)].join("\n\n") + "\n";
/** With the names that MySQL gave to its indexes and relations. */
export const settled = (m: Model): Model => m.map((t) => ({ ...t, fields: t.fields.map((f) => {
  const g = { ...f, indexName: f.index ? indexName(t, f) : undefined, linkName: linked(m, f) ? linkName(t, f) : undefined, checkName: f.check ? checkName(t, f) : undefined };
  for (const k of ["indexName", "linkName", "checkName"] as const) if (g[k] === undefined) delete g[k];
  return g;
}) }));

export const typeText = (m: Model, f: Field) => f.kind === "ref" ? tableById(m, f.ref)?.name ?? "?" : f.kind === "choice" ? (f.options ?? []).join(" | ") : f.key && f.auto ? "key" : f.kind === "boolean" ? "boolean" : typeOf(m, f).toLowerCase();

/** What someone types as a value, as SQL. */
export function sqlOf(m: Model, f: Field, text: string) {
  const t = text.trim();
  if (!t) return undefined;
  if (/^(now(\(\))?|today|current_\w+)$/i.test(t)) return f.kind === "day" ? "(CURRENT_DATE)" : "CURRENT_TIMESTAMP";
  if (/^null$/i.test(t)) return "NULL";
  
  if (/^\(.*\)$|^'.*'$/s.test(t)) return t;
  if (f.kind === "boolean") return /^(1|true|yes)$/i.test(t) ? "1" : "0";
  return isNumber(m, f) && !Number.isNaN(Number(t)) ? String(Number(t)) : lit(t);
}
/** A default as someone would type it. */
export const defaultText = (f: Field) => (f.default === undefined ? "" : f.kind === "boolean" ? (f.default === "1" ? "true" : "false") : /CURRENT/.test(f.default) ? "now" : /^'.*'$/s.test(f.default) ? f.default.slice(1, -1).replaceAll("''", "'") : f.default);

const KINDS: Record<string, Kind> = { varchar: "text", string: "text", char: "text", text: "long", longtext: "long", int: "integer", integer: "integer", number: "integer", bigint: "big", decimal: "decimal", money: "decimal", double: "real", float: "real", real: "real", bool: "boolean", boolean: "boolean", datetime: "date", timestamp: "date", date: "day", json: "json", blob: "blob", bytes: "blob" };
/** A column as someone types it: `price decimal(8,2)`, `status new|paid`, `user_id`, `stock int = 0`. The type may be guessed from the name. */
export function parseField(text: string, m: Model): Field | undefined {
  const [, name, first, rest = "", last, value] = /^\s*([A-Za-z_]\w*)(\?)?\s*:?\s*([^=]*?)(\?)?\s*(?:=\s*(.*?)\s*)?$/.exec(text) ?? [], optional = first || last;
  if (!name) return;
  const done = (part: Partial<Field>): Field => { const f = field({ name, optional: !!optional, ...part }); return value ? { ...f, default: sqlOf(m, f, value) } : f; };
  const refer = (t: Table) => done({ kind: "ref", ref: t.id, index: "index", onDelete: optional ? "SET NULL" : "CASCADE" });
  if (rest.includes("|")) return done({ kind: "choice", options: rest.split("|").map((s) => s.trim()).filter(Boolean) });
  const [, type = "", size] = /^(\w+)\s*(?:\(\s*(\d+(?:\s*,\s*\d+)?)\s*\)|\s(\d+))?$/.exec(rest) ?? [], kind = KINDS[type.toLowerCase()];
  if (kind) return done({ kind, ...(size && (kind === "text" || kind === "decimal") && { size: size.replace(/\s/g, "") }) });
  const wanted = (rest.replace(/^->\s*/, "") || (/^(\w+?)_?[Ii]d$/.exec(name)?.[1] ?? "")).toLowerCase();
  const to = (!rest && m.find((t) => keyField(t) && refName(t) === name)) || wanted && m.find((t) => keyField(t) && (t.name.toLowerCase() === wanted || singular(t.name).toLowerCase() === wanted));
  if (to) return refer(to);
  if (rest) return;
  if (/^(is|has|can)_|^(active|open|done|visible|enabled|published)$/.test(name)) return done({ kind: "boolean" });
  if (/_on$|^(day|due|birthday)$/.test(name)) return done({ kind: "day" });
  if (/_at$/.test(name)) return done({ kind: "date", ...(/^(created|updated)_at$/.test(name) && !value && { default: "CURRENT_TIMESTAMP" }), ...(name === "updated_at" && { touch: true }) });
  if (/(price|total|amount|cost)$/.test(name)) return done({ kind: "decimal", size: "10,2" });
  if (/(count|quantity|age|size|year|position|rating|stock|stars|percent)$/.test(name)) return done({ kind: "integer" });
  if (/(body|description|notes?|text|comment|bio)$/.test(name)) return done({ kind: "long" });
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
  /** Texts that are longer than the column will be, as SQL. */
  cut?: string;
  loses?: boolean;
};
/** `instant` only changes what the table says it is. `beside` works while the app writes. `copy` makes the table again, and writes to it wait. */
export type How = "instant" | "beside" | "copy" | "rows";
export type Statement = { sql: string; how: How; table: string; /** The steps it does. */ ids: string[] };

export const firstAnswer = (f: Field) => (["integer", "big", "decimal", "real"].includes(f.kind) ? "0" : f.kind === "boolean" ? "false" : f.kind === "choice" ? f.options?.[0] ?? "" : f.kind === "json" ? "{}" : f.kind === "date" || f.kind === "day" ? "now" : "");
/** How a typed answer is written in the migration. */
const answerSql = (m: Model, f: Field, answer: string) => (answer === "" && f.optional ? "NULL" : f.kind === "ref" || answer !== "" ? sqlOf(m, f, answer) ?? "NULL" : "''");

const width = (m: Model, f: Field) => { const t = typeOf(m, f); return Number(/^VARCHAR\((\d+)\)/i.exec(t)?.[1] ?? (/TEXT/i.test(t) ? 65535 : 0)); };
const GROUP = (f: Field, m?: Model): string => { const key = f.kind === "ref" ? keyField(tableById(m ?? [], f.ref)) : undefined; return key ? GROUP(key) : (["integer", "big", "decimal", "real", "boolean"].includes(f.kind) ? "number" : f.kind === "date" || f.kind === "day" ? "time" : f.kind === "ref" ? "number" : "word"); };
/** Whether an old value does not fit, as SQL. Nothing when all do. */
function unfit(m: Model, o: Field, f: Field) {
  const v = q(o.name), tests: string[] = [], worded = GROUP(o, m) !== "number";
  if (f.kind === "choice" && !(o.kind === "choice" && o.options!.every((x) => f.options!.includes(x)))) tests.push(`${v} NOT IN (${f.options!.map(lit).join(", ")})`);
  if (f.kind === "ref" && (o.kind !== "ref" || o.ref !== f.ref)) { const to = tableById(m, f.ref)!; tests.push(`${v} NOT IN (SELECT ${q(keyField(to)!.name)} FROM ${q(to.name)})`); }
  if (["integer", "big", "decimal", "real"].includes(f.kind) && worded) tests.push(`${v} NOT REGEXP '^-?[0-9]+([.][0-9]+)?$'`);
  if ((f.kind === "date" || f.kind === "day") && o.kind !== "date" && o.kind !== "day") tests.push(`${v} NOT REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}'`);
  if (f.check && f.check !== named(o.check, o.name, f.name)) tests.push(`NOT (${f.check.replace(new RegExp(`\\b${f.name}\\b`, "g"), v)})`);
  const fits = tests.join(" OR ");
  if (f.optional || !o.optional) return fits && (o.optional ? `${v} IS NOT NULL AND (${fits})` : fits);
  return `${v} IS NULL${fits && ` OR ${fits}`}`;
}
const inKind = (m: Model, f: Field) => `${typeText(m, f)}${f.optional ? ", optional" : ""}`;
const named = (check: string | undefined, from: string, to: string) => (from === to ? check : check?.replace(new RegExp(`\\b${from}\\b`, "g"), to));
/** The same column by another name: what it must be names it too. */
export const rename = (f: Field, name: string): Field => ({ ...f, name, check: named(f.check, f.name, name) });
const sameType = (old: Model, o: Field, now: Model, f: Field) => o.kind === f.kind && o.ref === f.ref && typeOf(old, o) === typeOf(now, f);
const DELETES: Record<OnDelete, string> = { "": "stops the delete", RESTRICT: "stops the delete", CASCADE: "deletes them too", "SET NULL": "leaves it empty" };

export function diff(old: Model, now: Model): Step[] {
  const steps: Step[] = [];
  for (const t of old) if (!tableById(now, t.id)) steps.push({ id: t.id, sign: "-", text: `Delete the table ${t.name} with its rows`, table: t.name, rowsOf: t.name, loses: true });
  for (const t of now) {
    const was = tableById(old, t.id);
    if (!was) {
      const refs = [...new Set(t.fields.filter((f) => f.kind === "ref").map((f) => tableById(now, f.ref)!.name))];
      steps.push({ id: t.id, sign: "+", text: `Create the table ${t.name}${refs.length ? `, which refers to ${refs.join(" and ")}` : ""}`, table: t.name });
      continue;
    }
    const at = { table: t.name, rowsOf: was.name };
    if (was.name !== t.name) steps.push({ id: t.id, sign: "~", text: `Rename the table ${was.name} to ${t.name}`, ...at });
    if (was.collation !== t.collation) steps.push({ id: `${t.id}:text`, sign: "~", text: `Compare the text of ${t.name} by ${t.collation}`, ...at });
    for (const f of was.fields) if (!t.fields.some((x) => x.id === f.id)) steps.push({ id: f.id, sign: "-", text: `Delete ${t.name}.${f.name}`, ...at, loses: true });
    for (const f of t.fields) {
      const o = was.fields.find((x) => x.id === f.id), name = `${t.name}.${f.name}`;
      if (!o) {
        const what = f.kind === "ref" ? `Relate ${t.name} to ${tableById(now, f.ref)!.name}, by ${f.name}` : `Add ${name}: ${inKind(now, f)}${f.default ? `, ${defaultText(f)} by default` : ""}`;
        steps.push({ id: f.id, sign: "+", text: what, ...at, ...(!f.optional && f.default === undefined && { ask: { why: "What the rows that exist get", field: f, optional: false }, bad: "TRUE" }) });
        continue;
      }
      const notes: string[] = [], v = q(o.name), bad = unfit(now, o, f), w = width(now, f);
      if (o.name !== f.name) notes.push(`Rename ${t.name}.${o.name} to ${f.name}`);
      if (!sameType(old, o, now, f)) notes.push(f.kind === "ref" ? `Relate ${t.name} to ${tableById(now, f.ref)!.name}, by ${f.name}` : f.kind === "choice" && o.kind === "choice" ? `Change the choices of ${name} to ${f.options!.join(", ")}` : `Change ${name} from ${typeText(old, o)} to ${typeText(now, f)}`);
      if (o.optional !== f.optional) notes.push(f.optional ? `Make ${name} optional` : `Make ${name} required`);
      if (o.default !== f.default) notes.push(f.default === undefined ? `Remove the default of ${name}` : `Make ${defaultText(f)} the default of ${name}`);
      if (!o.touch !== !f.touch) notes.push(f.touch ? `Set ${name} again on each change` : `Leave ${name} as it is on a change`);
      if ((o.comment ?? "") !== (f.comment ?? "")) notes.push(`Change the comment of ${name}`);
      if (named(o.check, o.name, f.name) !== f.check) notes.push(f.check ? `Only take ${name} where ${f.check}` : `Take any ${name}`);
      if (f.kind === "ref" && o.kind === "ref" && o.onDelete !== f.onDelete) notes.push(`Deleting a row of ${tableById(now, f.ref)!.name} ${DELETES[f.onDelete]}, for ${name}`);
      if (o.index !== f.index) notes.push(f.index === "unique" ? `Allow each ${name} only once` : f.index ? `Index ${name}` : `Remove the index of ${name}`);
      if (!notes.length) continue;
      const missing = o.optional && !f.optional, wrong = bad && bad !== `${v} IS NULL`;
      steps.push({ id: f.id, sign: "~", text: notes.join(". "), ...at, ...(w && width(old, o) > w && { cut: `CHAR_LENGTH(${v}) > ${w}` }), ...(bad && { bad, value: v, ask: { why: wrong ? (missing ? "Empty, or a value that does not fit" : "Where the value does not fit") : "What the rows without it get", field: f, optional: f.optional } }) });
    }
  }
  return steps;
}

const RANK: How[] = ["instant", "beside", "copy"];
/** Does something to SQL, but not to the texts in it. */
export const outside = (sql: string, to: (part: string) => string) => sql.split(/('(?:[^'\\]|''|\\[^])*')/).map((part, i) => (i % 2 ? part : to(part))).join("");
const NAME = "`(?:[^`]|``)+`|[\\w$]+";
/** The views as they read after the renames. MySQL does not follow those in a view. It writes every column with its table, or the short name of that. */
export const viewsAfter = (old: Model, now: Model, views: View[]): View[] => views.map((v) => {
  const tables = new Map(old.map((t) => [q(t.name), t])), short = new Map(tables);
  const next = (t: Table) => tableById(now, t.id) ?? t;
  outside(v.sql, (part) => { for (const [, name, as] of part.matchAll(new RegExp(`(?<![\\w$\`.])(${NAME})\\s+(?:as\\s+)?(${NAME})`, "gi"))) { const t = tables.get(name); if (t && !WORDS.has(as.toLowerCase())) short.set(as, t); } return part; });
  const sql = outside(v.sql, (part) => part.replace(new RegExp(`(?<![\\w$\`.])(${NAME})(?:\\.(${NAME})|(?![\\w$\`.(]))`, "g"), (all, name: string, column: string | undefined, at: number) => {
    const t = tables.get(name), to = t && short.get(name) === t ? q(next(t).name) : name;
    if (!column) return t && !/\bas\s+$/i.test(part.slice(0, at)) ? q(next(t).name) : all;
    const own = short.get(name), was = own?.fields.find((f) => q(f.name) === column);
    return `${to}.${(was && q(next(own!).fields.find((f) => f.id === was.id)?.name ?? was.name)) ?? column}`;
  }));
  return { ...v, sql };
});

/** What runs, in its order. MySQL applies each by itself, so a table changes in as few as it can. */
export function statementsOf(old: Model, now: Model, steps: Step[], answers: Record<string, string>, views: View[] = []): Statement[] {
  const all: Statement[] = [], late: Statement[] = [];
  const answer = (f: Field) => answerSql(now, f, answers[f.id] ?? (steps.find((s) => s.id === f.id)?.ask && !f.optional ? firstAnswer(f) : ""));
  const alter = (t: Table, clauses: { sql: string; how: How; id: string }[], to = all) => {
    if (!clauses.length) return;
    const how = RANK[Math.max(...clauses.map((c) => RANK.indexOf(c.how)))], end = how === "instant" ? ["ALGORITHM = INSTANT"] : how === "beside" ? ["ALGORITHM = INPLACE", "LOCK = NONE"] : [];
    to.push({ sql: `ALTER TABLE ${q(t.name)}\n${[...clauses.map((c) => c.sql), ...end].map((l) => `  ${l}`).join(",\n")};`, how, table: t.name, ids: [...new Set(clauses.map((c) => c.id))] });
  };
  for (const t of now) { const was = tableById(old, t.id); if (was && was.name !== t.name) all.push({ sql: `RENAME TABLE ${q(was.name)} TO ${q(t.name)};`, how: "instant", table: t.name, ids: [t.id] }); }
  all.push(...creates(now, (t) => !tableById(old, t.id)));
  for (const t of now) {
    const was = tableById(old, t.id);
    if (!was) continue;
    const first: Parameters<typeof alter>[1] = [], main: typeof first = [], after: typeof first = [], relate: typeof first = [], names: typeof first = [];
    const gone = was.fields.filter((o) => !t.fields.some((f) => f.id === o.id));
    if (was.collation !== t.collation) main.push({ sql: `CONVERT TO CHARACTER SET utf8mb4 COLLATE ${t.collation}`, how: "copy", id: `${t.id}:text` });
    for (const o of gone) {
      if (linked(old, o)) first.push({ sql: `DROP FOREIGN KEY ${q(linkName(was, o))}`, how: "beside", id: o.id });
      if (o.check && !o.inline) first.push({ sql: `DROP CONSTRAINT ${q(checkName(was, o))}`, how: "instant", id: o.id });
      main.push({ sql: `DROP COLUMN ${q(o.name)}`, how: o.index ? "beside" : "instant", id: o.id });
    }
    for (const f of t.fields) {
      const o = was.fields.find((x) => x.id === f.id), id = f.id;
      if (!o) {
        const given = !f.optional && f.default === undefined ? answer(f) : undefined, value = given ?? f.default;
        main.push({ sql: `ADD COLUMN ${columnSql(now, f, given)}`, how: value?.startsWith("(") || (value !== undefined && wide(now, f)) ? "copy" : "instant", id });
        // MariaDB would keep one that is the time.
        if (given !== undefined) after.push({ sql: /CURRENT/.test(given) ? `MODIFY COLUMN ${columnSql(now, f)}` : `ALTER COLUMN ${q(f.name)} DROP DEFAULT`, how: "instant", id });
        if (f.index) main.push({ sql: `ADD ${indexSql(t, f)}`, how: "beside", id });
        if (linked(now, f)) relate.push({ sql: `ADD ${linkSql(now, t, f)}`, how: "copy", id });
        if (f.check && !f.inline) relate.push({ sql: `ADD ${checkSql(t, f)}`, how: "copy", id });
        continue;
      }
      const typed = sameType(old, o, now, f), check = named(o.check, o.name, f.name), v = q(o.name), step = steps.find((s) => s.id === id);
      const relinked = linked(old, o) !== linked(now, f) || (linked(now, f) && (o.ref !== f.ref || o.onDelete !== f.onDelete));
      if (relinked && linked(old, o)) first.push({ sql: `DROP FOREIGN KEY ${q(linkName(was, o))}`, how: "beside", id });
      if (o.check && !o.inline && (o.check !== f.check || o.name !== f.name)) first.push({ sql: `DROP CONSTRAINT ${q(checkName(was, o))}`, how: "instant", id });
      // Through text, which holds the old values and the new ones.
      const bridge = o.kind !== f.kind && (GROUP(o, old) !== GROUP(f, now) ? o.kind !== "text" && o.kind !== "long" : o.kind === "choice" || o.kind === "json");
      if (bridge) first.push({ sql: `MODIFY COLUMN ${columnSql(now, { ...o, kind: o.kind === "json" ? "long" : "text", declared: undefined, size: undefined, default: undefined, touch: undefined, optional: o.optional || f.optional })}`, how: "copy", id });
      if (step?.bad || step?.cut) {
        const to = answer(f), into = (sql: string, where: string) => late.push({ sql: `UPDATE ${q(t.name)}\nSET ${v} = ${sql}\nWHERE ${where};`, how: "rows", table: t.name, ids: [id] });
        // The old column has to take the answer first.
        const empty = to === "NULL" && !o.optional, extra = o.kind === "choice" && f.kind === "choice" ? f.options!.filter((x) => !o.options!.includes(x) && lit(x) === to) : [];
        if (!bridge && step.bad && (empty || extra.length)) first.push({ sql: `MODIFY COLUMN ${columnSql(old, { ...o, optional: o.optional || empty, options: o.options && [...o.options, ...extra] })}`, how: empty ? "beside" : "instant", id });
        if (step.cut) into(`LEFT(${v}, ${width(now, f)})`, step.cut);
        if (step.bad) into(to, step.bad);
      }
      if (!typed && f.kind === "boolean") late.push({ sql: `UPDATE ${q(t.name)}\nSET ${v} = ${GROUP(o, old) === "number" ? `${v} <> 0` : `${v} IN ('1', 'true', 'yes')`};`, how: "rows", table: t.name, ids: [id] });
      if (!typed && f.kind === "json") late.push({ sql: `UPDATE ${q(t.name)}\nSET ${v} = JSON_QUOTE(${v})\nWHERE NOT JSON_VALID(${v});`, how: "rows", table: t.name, ids: [id] });
      const more = f.kind === "choice" && o.kind === "choice" && o.options!.every((x, i) => f.options![i] === x);
      const longer = f.kind === "text" && o.kind === "text" && !o.declared && width(now, f) >= width(old, o) && (width(old, o) < 64) === (width(now, f) < 64);
      const whole = !typed || o.optional !== f.optional || !o.touch !== !f.touch || (o.comment ?? "") !== (f.comment ?? "") || (o.default !== f.default && (wide(now, f) || /CURRENT/.test(`${o.default}${f.default}`))) || (!!o.inline && check !== f.check);
      if (whole) main.push({ sql: o.name === f.name ? `MODIFY COLUMN ${columnSql(now, f)}` : `CHANGE COLUMN ${v} ${columnSql(now, f)}`, how: !typed && !more && !longer ? "copy" : longer && !typed || o.optional !== f.optional ? "beside" : "instant", id });
      else {
        // A relation that goes by it keeps other changes from the same ALTER.
        const held = linked(old, o) || links(old).some((l) => l.to.id === t.id && o.key);
        if (o.name !== f.name) (held ? names : main).push({ sql: `RENAME COLUMN ${v} TO ${q(f.name)}`, how: held ? "beside" : "instant", id });
        // By its old name: every part of one ALTER sees the table as it was.
        if (o.default !== f.default) (o.name === f.name ? main : after).push({ sql: `ALTER COLUMN ${q(f.name)} ${f.default === undefined ? "DROP DEFAULT" : `SET ${defaultSql(now, f)}`}`, how: "instant", id });
      }
      if (o.index !== f.index) {
        if (o.index) main.push({ sql: `DROP INDEX ${q(indexName(was, o))}`, how: "beside", id });
        if (f.index) (o.index ? after : main).push({ sql: `ADD ${indexSql(t, f)}`, how: "beside", id });
      }
      if (relinked && linked(now, f)) relate.push({ sql: `ADD ${linkSql(now, t, f)}`, how: "copy", id });
      if (f.check && !f.inline && (check !== f.check || o.name !== f.name)) relate.push({ sql: `ADD ${checkSql(t, f)}`, how: "copy", id });
    }
    alter(t, first);
    all.push(...late.splice(0));
    alter(t, main);
    alter(t, names);
    alter(t, after);
    alter(t, relate);
  }
  // The relations to a table that goes are gone by now.
  const lost = inOrder(old).reverse().filter((t) => !tableById(now, t.id));
  if (lost.length) all.push({ sql: `DROP TABLE ${lost.map((t) => q(t.name)).join(", ")};`, how: "instant", table: lost[0].name, ids: lost.map((t) => t.id) });
  const shown = viewsAfter(old, now, views), changed = shown.filter((v, i) => v.sql !== views[i].sql);
  return [...all, ...changed.map((v): Statement => ({ sql: viewSql(v), how: "instant", table: v.name, ids: [] }))];
}
export const migrationOf = (...all: Parameters<typeof statementsOf>) => { const s = statementsOf(...all).map((s) => s.sql).join("\n\n"); return s && `${s}\n`; };

export const nameOf = (steps: Step[]) => (steps[0]?.text ?? "change").replace(/[.,:](\s.*)?$/, "").toLowerCase().replace(/\b(the|table|with|its|rows)\b/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").replace(/^(create|rename|delete|change)$/, "$1-table").slice(0, 40);

/** Tables to start from. */
const refTo = (t: Table, part: Partial<Field> = {}) => field({ name: `${singular(t.name)}_id`, kind: "ref", ref: t.id, index: "index", onDelete: "CASCADE", ...part });
const created = () => field({ name: "created_at", kind: "date", default: "CURRENT_TIMESTAMP" });
export const STARTERS: Record<string, () => Model> = {
  "Users and sessions": () => {
    const users = newTable("users", 0, 0, [field({ name: "name", size: "80" }), field({ name: "email", size: "120", index: "unique" }), field({ name: "password_hash" }), created()]);
    return [users, newTable("sessions", 340, 0, [refTo(users), field({ name: "device", size: "80" }), created()])];
  },
  Blog: () => {
    const authors = newTable("authors", 0, 0, [field({ name: "name", size: "80" })]);
    const posts = newTable("posts", 340, 0, [refTo(authors), field({ name: "title", size: "200" }), field({ name: "body", kind: "long" }), field({ name: "published", kind: "boolean", default: "0" }), created()]);
    return [authors, posts, newTable("comments", 680, 0, [refTo(posts), field({ name: "text", kind: "long" }), created()])];
  },
  Tasks: () => {
    const projects = newTable("projects", 0, 0, [field({ name: "name", size: "80" })]);
    return [projects, newTable("tasks", 340, 0, [refTo(projects), field({ name: "title", size: "200" }), field({ name: "status", kind: "choice", options: ["todo", "doing", "done"], default: "'todo'", index: "index" }), field({ name: "due", kind: "day", optional: true })])];
  },
};
