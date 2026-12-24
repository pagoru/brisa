/** What a server tells about its tables, as the diagram and the rows take it. A table's id is its name, so it stays the same each time it is read. */
import type { MyField, MyTableInfo } from "./api";
import { arrange, defaultText, keyField, lit, outside, q, spot, tableById, typeOf, typeText, type Field, type Kind, type Model, type OnDelete, type Table, type View } from "./model";

type Column = { table: string; name: string; type: string; nullable: boolean; default: string | null; key: boolean; extra: string; comment: string; collation: string | null; generated: string };
type Link = { table: string; name: string; column: string; schema: string | null; to: string; field: string; onUpdate: string; onDelete: string };
/** `mysql_project` in app/core/src/db/mysql/tables.rs. */
export type Structure = {
  maria: boolean;
  collation: string;
  tables: { name: string; view: boolean; rows: number | null; exact: boolean; collation: string; comment: string }[];
  columns: Column[];
  indexes: { table: string; name: string; unique: boolean; column: string | null; partial: boolean }[];
  links: Link[];
  checks: { table: string; name: string; sql: string; /** MariaDB keeps it with its column, whose first name it has. */ inline: boolean }[];
  views: View[];
};
export type Places = Record<string, [number, number]>;

/** Without what a server adds: the set of each text, backticks where a name needs none, and parentheses around it all. */
export function clean(sql: string) {
  let text = outside(sql, (s) => s.replace(/_(?:utf8mb[34]|utf8|latin1|ascii|binary)\s*$/, "").replace(/`((?:[^`]|``)+)`/g, (_, name) => q(name.replaceAll("``", "`")))).trim();
  while (/^\(.*\)$/s.test(text) && closes(text)) text = text.slice(1, -1).trim();
  return text;
}
/** The first parenthesis ends with the last one. */
function closes(sql: string) {
  let deep = 0, end = 0, at = 0;
  outside(sql, (s) => { for (const c of s) { if (c === "(") deep++; else if (c === ")" && !--deep) end ||= at + 1; at++; } return s; });
  return end === at;
}

const KINDS: Record<string, Kind> = { varchar: "text", text: "long", int: "integer", bigint: "big", decimal: "decimal", double: "real", datetime: "date", date: "day", enum: "choice", json: "json", longblob: "blob" };
/** Types that Brisa does not write by itself, and what they are most like. */
const LIKE: Record<string, Kind> = { char: "text", set: "text", time: "text", year: "integer", tinytext: "long", mediumtext: "long", longtext: "long", tinyint: "integer", smallint: "integer", mediumint: "integer", float: "real", timestamp: "date" };
function kindOf(type: string): Partial<Field> & { kind: Kind } {
  const [, base = "", size, more = ""] = /^(\w+)(?:\((.*)\))?(.*)$/s.exec(type) ?? [], kind = KINDS[base];
  if (type === "tinyint(1)") return { kind: "boolean" };
  if (kind === "choice") return { kind, options: [...size.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replaceAll("''", "'")) };
  // The size of a whole number is only how some programs show it.
  if (kind && !more && (!size || !["double", "datetime"].includes(base))) return { kind, ...(size && (base === "varchar" || base === "decimal") && { size }) };
  const declared = type.replace(/^\w+|unsigned|zerofill/g, (w) => w.toUpperCase()).replace(/^((?:TINY|SMALL|MEDIUM|BIG)?INT)\(\d+\)(?! ZEROFILL| UNSIGNED ZEROFILL)/, "$1");
  return { kind: kind ?? LIKE[base] ?? "blob", declared };
}

/** A default as SQL. MySQL tells a text bare, and MariaDB as it is written. */
function defaultOf(c: Column, f: Pick<Field, "kind" | "declared">, maria: boolean) {
  const text = c.default;
  if (text === null || (maria && text === "NULL")) return undefined;
  const now = /^current_timestamp(\(\d*\))?/i.exec(text);
  if (now) return `CURRENT_TIMESTAMP${now[1] && now[1] !== "()" ? now[1] : ""}`;
  if (/^b'/.test(text)) return text;
  if (maria) return /^'.*'$/s.test(text) || /^-?[\d.]+(e[-+]?\d+)?$/i.test(text) ? text : `(${text})`;
  if (/DEFAULT_GENERATED/.test(c.extra)) return `(${clean(text)})`;
  return ["integer", "big", "decimal", "real", "boolean"].includes(f.kind) ? text : lit(text);
}

const DELETE: Record<string, OnDelete> = { CASCADE: "CASCADE", "SET NULL": "SET NULL", RESTRICT: "RESTRICT" };
const ruled = (rule: string) => (/^(NO ACTION|RESTRICT)$/.test(rule) ? undefined : rule);
const groups = <T,>(all: T[], key: (one: T) => string) => { const found = new Map<string, T[]>(); for (const one of all) found.set(key(one), [...(found.get(key(one)) ?? []), one]); return [...found.values()]; };

export function modelOf(s: Structure, places: Places = {}): Model {
  const indexes = groups(s.indexes, (i) => `${i.table}\n${i.name}`), links = groups(s.links, (l) => `${l.table}\n${l.name}`);
  const keys = (table: string) => s.columns.filter((c) => c.table === table && c.key);
  const named = (check: string, name: string) => new RegExp(`(?<![\\w.])(?:${q(name).replace(/[$`.*+?()[\]{}|\\^]/g, "\\$&")})(?!\\w)`).test(check.replace(/'(?:[^'\\]|''|\\[^])*'/g, "''"));
  const model = s.tables.filter((t) => !t.view).map((t): Table => {
    const more: string[] = [], own = s.columns.filter((c) => c.table === t.name), of = <T extends { table: string }>(all: T[][]) => all.filter(([one]) => one.table === t.name);
    const checks = s.checks.filter((c) => c.table === t.name).map((c) => ({ ...c, sql: clean(c.sql) }));
    const refs = of(links), drawn = new Set<unknown>();
    const fields = own.map((c): Field => {
      const valid = c.type === "longtext" ? checks.find((k) => k.inline && k.sql.toLowerCase() === `json_valid(${q(c.name).toLowerCase()})`) : undefined, isJson = !!valid;
      const { kind, ...rest } = isJson ? { kind: "json" as const } : kindOf(c.type);
      const link = refs.find((l) => l.length === 1 && l[0].column === c.name && !l[0].schema && keys(l[0].to).length === 1 && keys(l[0].to)[0].name === l[0].field);
      const mine = of(indexes).filter((i) => i.length === 1 && i[0].column === c.name && !i[0].partial && i[0].name !== "PRIMARY"), index = mine.find(([i]) => i.unique) ?? mine[0];
      const check = checks.find((k) => k !== valid && own.filter((o) => named(k.sql, o.name)).map((o) => o.name).join("\n") === c.name);
      const extra = /GENERATED/.test(c.extra.replace("DEFAULT_GENERATED", "")) ? `GENERATED ALWAYS AS (${clean(c.generated)}) ${/STORED|PERSISTENT/.test(c.extra) ? "STORED" : "VIRTUAL"}` : undefined;
      [link, index, check].forEach((x) => x && drawn.add(x));
      if (valid) drawn.add(valid);
      const f: Field = {
        id: `${t.name}.${c.name}`, name: c.name, ...rest, kind: link ? "ref" : kind, onDelete: link ? (s.maria && link[0].onDelete === "RESTRICT" ? "" : DELETE[link[0].onDelete] ?? "") : "",
        optional: c.nullable, key: c.key, index: index ? (index[0].unique ? "unique" : "index") : "",
        default: defaultOf(c, { kind }, s.maria), check: check?.sql, auto: /auto_increment/i.test(c.extra), touch: /on update/i.test(c.extra), comment: c.comment, extra,
        invisible: /INVISIBLE/.test(c.extra), collation: c.collation && c.collation !== t.collation && !isJson ? c.collation : undefined,
        indexName: index?.[0].name, linkName: link?.[0].name, checkName: check?.name, inline: check?.inline,
        ...(link && { ref: link[0].to, onUpdate: ruled(link[0].onUpdate), declared: c.type, size: undefined, options: undefined }),
      };
      for (const key of Object.keys(f) as (keyof Field)[]) if (f[key] === undefined || f[key] === false && key !== "optional" && key !== "key" || f[key] === "" && !["index", "onDelete"].includes(key)) delete f[key];
      return f;
    });
    for (const i of of(indexes)) if (i[0].name !== "PRIMARY" && !drawn.has(i)) more.push(i.some((c) => !c.column || c.partial) ? `-- An index that Brisa does not draw: ${q(i[0].name)}` : `${i[0].unique ? "UNIQUE " : ""}KEY ${q(i[0].name)} (${i.map((c) => q(c.column!)).join(", ")})`);
    for (const l of refs) if (!drawn.has(l)) more.push(`CONSTRAINT ${q(l[0].name)} FOREIGN KEY (${l.map((x) => q(x.column)).join(", ")}) REFERENCES ${l[0].schema ? `${q(l[0].schema)}.` : ""}${q(l[0].to)} (${l.map((x) => q(x.field)).join(", ")})${ruled(l[0].onDelete) ? ` ON DELETE ${l[0].onDelete}` : ""}${ruled(l[0].onUpdate) ? ` ON UPDATE ${l[0].onUpdate}` : ""}`);
    for (const c of checks) if (!drawn.has(c)) more.push(`CONSTRAINT ${q(c.name)} CHECK (${c.sql})`);
    return { id: t.name, name: t.name, collation: t.collation, fields, x: 0, y: 0, ...(more.length && { more }) };
  });
  // A reference has the type of what it refers to, unless its table says another one.
  for (const t of model) for (const f of t.fields) if (f.kind === "ref") {
    const { declared, ...rest } = f, key = keyField(tableById(model, f.ref))!, written = kindOf(declared!), own = typeOf(model, { ...f, ...written, declared: written.declared });
    if (own === typeOf(model, key)) t.fields[t.fields.indexOf(f)] = rest;
    else f.declared = own;
  }
  return placed(model, places);
}

/** Where each table was, and the others where there is room. */
function placed(model: Model, places: Places) {
  const known = model.filter((t) => places[t.name]).map((t) => ({ ...t, x: places[t.name][0], y: places[t.name][1] }));
  if (!known.length) return arrange(model);
  const right = Math.max(...known.map((t) => t.x)) + 340, all = [...known];
  for (const t of model) if (!places[t.name]) all.push({ ...t, ...spot(all, right, known[0].y, t.fields.length) });
  return model.map((t) => all.find((x) => x.id === t.id)!);
}

/** The queries of the views, as a person would write them. */
export const viewsOf = (s: Structure, database: string): View[] => s.views.map((v) => ({
  name: v.name,
  sql: clean(outside(v.sql, (part) => part.replaceAll(`\`${database.replaceAll("`", "``")}\`.`, "")))
    .replace(/^select /, "SELECT ").replace(/ (from|where|group by|having|order by|limit) (?=(?:[^']*'[^']*')*[^']*$)/g, (_, w) => `\n${w.toUpperCase()} `),
}));

const PLAIN: Record<Kind, MyField["plain"]> = { text: "text", long: "text", integer: "number", big: "number", decimal: "number", real: "number", boolean: "boolean", date: "date", day: "date", choice: "option", json: "json", blob: "blob", ref: "text" };
export function infoOf(s: Structure, model: Model): MyTableInfo[] {
  return s.tables.map((t) => {
    const drawn = tableById(model, t.name);
    const fields = s.columns.filter((c) => c.table === t.name).map((c): MyField => {
      const f = drawn?.fields.find((f) => f.name === c.name), is = kindOf(c.type), json = f?.kind === "json", link = s.links.find((l) => l.table === t.name && l.column === c.name && !l.schema && s.links.filter((o) => o.table === l.table && o.name === l.name).length === 1);
      const type = f && f.kind !== "ref" ? typeText(model, f) : is.options?.join(" | ") ?? c.type;
      return {
        name: c.name, type: type === "key" ? c.type : type, optional: c.nullable, key: c.key, plain: json ? "json" : PLAIN[is.kind],
        ...(link && { ref: { table: link.to, field: link.field } }), ...(is.options && { options: is.options }),
        ...(f?.default !== undefined && { default: defaultText(f) }), ...(f?.extra && { fixed: true }), ...(f?.auto && { auto: true }), ...((f?.index === "unique" || c.key) && { once: true }),
      };
    });
    const into = s.links.filter((l) => l.to === t.name && !l.schema && s.links.filter((o) => o.table === l.table && o.name === l.name).length === 1);
    return { name: t.name, view: t.view, count: t.rows ?? 0, about: !t.view && !t.exact, fields, incoming: into.map((l) => ({ table: l.table, field: l.column, column: l.field, onDelete: l.onDelete })) };
  });
}
