/** The diagram and the rows' forms, from what SQLite says of a database (app/core/src/sqlite/schema.rs). */
import type { LiteField, LiteTableInfo } from "./api";
import { arrange, box, defaultText, keyField, q, typeText, type Field, type Kind, type Model, type OnDelete, type Table, type Trigger, type View } from "./model";
import { after, has, partsOf, tokens, bare } from "./sql";

export type RawColumn = { name: string; type: string; required: boolean; default: string | null; key: number; generated: boolean };
type RawReference = { id: number; from: string; table: string; to: string | null; onUpdate: string; onDelete: string };
type RawIndex = { name: string; unique: boolean; origin: string; partial: boolean; columns: (string | null)[]; sql: string | null };
export type RawTable = { name: string; sql: string; module: boolean; strict: boolean; withoutRowid: boolean; columns: RawColumn[]; references: RawReference[]; indexes: RawIndex[] };
export type RawSchema = { tables: RawTable[]; views: (View & { columns: RawColumn[] })[]; triggers: Trigger[] };
export type Places = Record<string, [number, number]>;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const NORMAL: Record<string, Kind> = { INTEGER: "integer", REAL: "real", TEXT: "text", BLOB: "blob", ANY: "any" };
/** SQLite takes any word as a type, so this is what it is most likely meant to hold. */
const kindOf = (type: string): Kind => NORMAL[type] ?? (/BOOL/.test(type) ? "boolean" : /DATE|TIME/.test(type) ? "date" : /INT/.test(type) ? "integer" : /CHAR|CLOB|TEXT|UUID/.test(type) ? "text" : /REAL|FLOA|DOUB|DEC|NUM/.test(type) ? "real" : /BLOB/.test(type) ? "blob" : "any");
/** A default as it has to be written: SQLite tells an expression without its brackets. */
const defaultSql = (text: string) => /^([-+]?\s*[\d.][\w.+-]*|'(?:[^']|'')*'|"(?:[^"]|"")*"|x'[\da-f]*'|null|true|false|current_\w+|\(.*\))$/is.test(text.trim()) ? text.trim() : `(${text.trim()})`;

/** A check that a kind of column has, or nothing. */
function kindIn(check: string, name: string): { kind: Kind; options?: string[] } | undefined {
  const all = tokens(check), mine = (i: number) => (all[i]?.kind === "word" || all[i]?.kind === "name") && same(bare(all[i].text), name), text = all.map((t) => t.text.toLowerCase());
  if (text[0] === "json_valid" && text.length === 4 && mine(2)) return { kind: "json" };
  if (mine(0) && text[1] === "is" && text[2] === "datetime" && mine(4) && text.length === 6) return { kind: "date" };
  if (!mine(0) || text[1] !== "in" || text[2] !== "(" || text.at(-1) !== ")") return;
  const values = all.slice(3, -1);
  if (!values.every((t, i) => (i % 2 ? t.text === "," : t.kind === "text" || /^[01]$/.test(t.text))) || !(values.length % 2)) return;
  const options = values.filter((_, i) => !(i % 2)).map((t) => t.text);
  if (options.join() === "0,1") return { kind: "boolean" };
  if (options.every((o) => o.startsWith("'"))) return { kind: "choice", options: options.map((o) => o.slice(1, -1).replaceAll("''", "'")) };
}

function tableOf(raw: RawTable, all: RawTable[]): Table {
  const { name, columns, references, indexes } = raw;
  const parts = partsOf(raw.sql), more: string[] = [], rest: string[] = [], fixed: string[] = [];
  const find = (table: string) => all.find((t) => same(t.name, table));
  const keys = columns.filter((c) => c.key);
  if (keys.length > 1 && keys.some((c, i) => c.key !== i + 1)) fixed.push("a key in another order than its columns");
  if (columns.some((c) => c.generated)) fixed.push("a column that is worked out from others");
  if (parts.some((p) => has(p.words, "on", "conflict"))) fixed.push("an ON CONFLICT rule");
  if (parts.some((p) => has(p.words, "deferrable"))) fixed.push("a relation that is checked later");
  const fields = columns.map((c): Field => {
    const part = parts.find((p) => p.name !== undefined && same(p.name, c.name)), words = part?.words ?? [], type = c.type.toUpperCase();
    const f: Field = { id: `${name}.${c.name}`, name: c.name, kind: kindOf(type), optional: !c.required && !c.key, key: !!c.key, index: "", onDelete: "" };
    if (!NORMAL[type]) f.declared = c.type;
    if (c.default !== null) f.default = defaultSql(c.default);
    if (c.generated) f.generated = true;
    if (has(words, "autoincrement")) f.auto = true;
    const collate = words.findIndex((w) => w.kind === "word" && same(w.text, "collate"));
    if (collate >= 0 && words[collate + 1]) f.collate = words[collate + 1].text;
    const refs = references.filter((r) => same(r.from, c.name)), ref = refs[0], several = ref && references.filter((r) => r.id === ref.id).length > 1;
    const to = ref && find(ref.table), key = to?.columns.filter((x) => x.key);
    if (refs.length > 1 || several) fixed.push("a relation of several columns");
    else if (ref && (!to || key!.length !== 1 || (ref.to !== null && !same(ref.to, key![0].name)))) fixed.push(`a relation to ${ref.table} that is not by its key`);
    else if (ref && ref.onDelete === "SET DEFAULT") fixed.push("a relation that goes back to a default");
    const checks: string[] = [];
    for (const check of part ? after(raw.sql, words, "check") : []) {
      const it = kindIn(check, c.name);
      if (it && !ref && type !== (it.kind === "boolean" ? "INTEGER" : "TEXT")) f.declared = c.type;
      // One that the kind would not write by itself stays as it was written.
      if (!it || ref || checks.length || f.options || (it.kind === "boolean" || it.kind === "date" ? f.declared !== undefined : false)) { checks.push(check); if (it && !ref && !f.options) f.kind = it.kind; }
      else f.kind = it.kind, f.options = it.options;
    }
    if (checks.length) f.check = checks.length === 1 ? checks[0] : checks.map((c) => `(${c})`).join(" AND ");
    if (ref && to && key?.length === 1 && !several) {
      f.kind = "ref";
      f.ref = to.name;
      f.declared = c.type.toUpperCase() === key[0].type.toUpperCase() ? undefined : c.type;
      f.onDelete = (["CASCADE", "SET NULL", "RESTRICT"].includes(ref.onDelete) ? ref.onDelete : "") as OnDelete;
      if (ref.onUpdate !== "NO ACTION") f.onUpdate = ref.onUpdate;
    }
    return f;
  });
  for (const i of indexes) {
    if (i.origin === "pk") continue;
    const f = i.columns.length === 1 && i.columns[0] !== null && !i.partial ? fields.find((f) => same(f.name, i.columns[0]!)) : undefined;
    // `(name DESC)` and such are more than the diagram writes.
    const plain = !i.sql || tokens(i.sql.slice(i.sql.lastIndexOf("("))).length === 3;
    if (f && !f.index && plain) { f.index = i.unique ? "unique" : "index"; if (i.origin === "u") f.inline = true; else f.indexName = i.name; }
    else if (i.sql) more.push(i.sql);
    else if (i.columns.length === 1) fixed.push("a column that is unique twice");
  }
  for (const p of parts) {
    if (p.name !== undefined) continue;
    const words = p.words, one = after(p.sql, tokens(p.sql), "unique")[0];
    if (has(words, "primary", "key") || has(words, "foreign", "key") || (one !== undefined && tokens(one).length === 1)) continue;
    rest.push(p.sql);
  }
  return {
    id: name, name, fields: raw.module ? fields.map((f) => ({ ...f, declared: undefined })) : fields, more, rest, strict: raw.strict, x: NaN, y: NaN,
    ...(raw.withoutRowid && { withoutRowid: true }),
    ...(raw.module ? { module: true, fixed: "A module of SQLite looks after this table, so it only changes with a query." } : fixed.length && { fixed: `It has ${[...new Set(fixed)].join(" and ")}, which Brisa cannot write again. What changes the table in place still works.` }),
  };
}

export function modelOf({ tables }: RawSchema, places: Places): Model {
  const model = tables.map((t): Table => { const [x, y] = places[t.name] ?? [NaN, NaN]; return { ...tableOf(t, tables), x, y }; });
  if (model.every((t) => Number.isNaN(t.x))) return arrange(model);
  // The ones without a place go below the others.
  let y = Math.max(...model.map((t) => (Number.isNaN(t.y) ? 0 : t.y + box.height(t))));
  return model.map((t) => (Number.isNaN(t.x) ? ((y += 40), { ...t, x: 0, y: (y += box.height(t)) - box.height(t) }) : t));
}

function infoOf(m: Model, f: Field, column?: RawColumn): LiteField {
  const to = m.find((x) => x.id === f.ref), key = to && keyField(to), type = typeText(m, f);
  const kind = f.kind === "ref" ? (key && ["integer", "real"].includes(key.kind) ? "integer" : "text") : f.kind;
  return {
    name: f.name, type: type === "key" ? "integer" : type, optional: f.optional, key: f.key, ref: to && key ? { table: to.name, field: key.name } : undefined, options: f.options,
    default: f.default === undefined ? undefined : f.kind === "date" && /CURRENT|now/i.test(f.default) ? "now" : defaultText(f),
    plain: kind === "integer" || kind === "real" ? "number" : kind === "choice" ? "option" : kind === "any" ? "text" : kind, generated: column?.generated || undefined,
  };
}
/** The tables and views, for the rows and the queries. */
export function infosOf(raw: RawSchema, counts: Record<string, number | null>): LiteTableInfo[] {
  const m = modelOf(raw, {});
  return [
    ...m.map((t): LiteTableInfo => ({
      name: t.name, view: false, count: counts[t.name] ?? null, fields: t.fields.map((f) => infoOf(m, f, raw.tables.find((r) => r.name === t.name)!.columns.find((c) => c.name === f.name))),
      incoming: m.flatMap((o) => o.fields.filter((f) => f.ref === t.id && keyField(t)).map((f) => ({ table: o.name, field: f.name, column: keyField(t)!.name, onDelete: f.onDelete }))),
    })),
    ...raw.views.map((v): LiteTableInfo => ({
      name: v.name, view: true, count: counts[v.name] ?? null, incoming: [],
      fields: v.columns.map((c) => ({ name: c.name, type: c.type.toLowerCase(), optional: true, key: false, plain: /INT|REAL|NUM|DEC|FLOA|DOUB/i.test(c.type) ? "number" : "text" })),
    })),
  ];
}
/** A value of a key as SQL. */
export const keySql = (value: unknown) => (typeof value === "number" ? String(value) : value === null ? "NULL" : typeof value === "object" ? `x'${(value as { blob: string }).blob}'` : `'${String(value).replaceAll("'", "''")}'`);
/** `name = 'Ana'`, for a field. */
export const isSql = (field: string, value: unknown) => `${q(field)} = ${keySql(value)}`;
