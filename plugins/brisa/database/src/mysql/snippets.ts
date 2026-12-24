/** Queries to start from, with a table's own columns and a row that exists. */
import { myNames, type MyField, type MyTableInfo } from "./api";
import { lit, q, singular } from "./model";

const said = (f: MyField, text: string) => (f.plain === "number" || f.plain === "boolean" ? text || "1" : lit(text));
function valueOf(f: MyField, ids: Record<string, string>) {
  if (f.ref) { const id = ids[f.ref.table] ?? ""; return /^-?\d+$/.test(id) ? id : lit(id); }
  if (f.options) return said(f, f.options[0]);
  return f.plain === "number" ? "1" : f.plain === "boolean" ? "1" : f.plain === "json" ? "'{}'" : f.plain === "date" ? "CURRENT_TIMESTAMP" : f.plain === "blob" ? "''" : lit(/email/.test(f.name) ? "new@mail.example" : `new ${f.name}`);
}

/** Each kind of query on a table, by what it does. */
export async function queriesOf(id: string, table: MyTableInfo): Promise<{ label: string; text: string }[]> {
  const ids: Record<string, string> = {};
  for (const name of new Set([table.name, ...table.fields.flatMap((f) => f.ref?.table ?? [])])) ids[name] = await myNames(id, name).then((rows) => rows[0]?.id ?? "", () => "");
  const t = q(table.name), keys = table.fields.filter((f) => f.key), own = table.fields.filter((f) => !f.key), key = keys.length === 1 ? keys[0] : undefined;
  const first = own.find((f) => f.options && f.plain === "option") ?? own.find((f) => !f.ref) ?? own[0], ref = own.find((f) => f.ref) ?? keys.find((f) => f.ref), other = table.incoming[0];
  const row = key ? `${q(key.name)} = ${/^-?\d+$/.test(ids[table.name]) && key.plain === "number" ? ids[table.name] : lit(ids[table.name])}` : keys.length ? keys.map((f) => `${q(f.name)} = ${valueOf(f, ids)}`).join(" AND ") : "TRUE";
  const newest = key && key.plain === "number" ? `\nORDER BY ${q(key.name)} DESC` : "";
  const list = [
    { label: "List Rows", text: `SELECT *\nFROM ${t}${newest}\nLIMIT 100;` },
    ...(first ? [{ label: "Find Rows by a Column", text: `SELECT *\nFROM ${t}\nWHERE ${q(first.name)} = ${valueOf(first, ids)};` }, { label: "Count by a Column", text: `SELECT ${q(first.name)}, count(*) AS total\nFROM ${t}\nGROUP BY ${q(first.name)}\nORDER BY total DESC;` }] : []),
  ];
  if (table.view) return list;
  return [
    ...list,
    ...(ref ? [{ label: `Join with ${ref.ref!.table}`, text: `SELECT ${t}.*, ${q(ref.ref!.table)}.*\nFROM ${t}\n${ref.optional ? "LEFT " : ""}JOIN ${q(ref.ref!.table)} ON ${q(ref.ref!.table)}.${q(ref.ref!.field)} = ${t}.${q(ref.name)}\nLIMIT 100;` }] : []),
    ...(other && key ? [{ label: `Count Its ${other.table}`, text: `SELECT ${t}.*, count(${q(other.table)}.${q(other.field)}) AS ${other.table}\nFROM ${t}\nLEFT JOIN ${q(other.table)} ON ${q(other.table)}.${q(other.field)} = ${t}.${q(key.name)}\nGROUP BY ${t}.${q(key.name)};` }] : []),
    ...(key ? [{ label: "Get One Row by Its Key", text: `SELECT *\nFROM ${t}\nWHERE ${q(key.name)} = :${singular(table.name)};` }] : []),
    ...(key && !key.ref && first ? [{ label: "Insert or Change a Row", text: (() => { const cells = table.fields.filter((f) => f === key || f === first || (!f.optional && f.default === undefined)); return `INSERT INTO ${t} (${cells.map((f) => q(f.name)).join(", ")})\nVALUES (${cells.map((f) => (f === key ? (/^-?\d+$/.test(ids[table.name]) && key.plain === "number" ? ids[table.name] : lit(ids[table.name])) : valueOf(f, ids))).join(", ")})\nON DUPLICATE KEY UPDATE ${q(first.name)} = VALUES(${q(first.name)});`; })() }] : []),
    { label: "Insert a Row", text: (() => { const cells = table.fields.filter((f) => !f.optional && f.default === undefined && !(f.key && f.plain === "number" && !f.ref)); return cells.length ? `INSERT INTO ${t} (${cells.map((f) => q(f.name)).join(", ")})\nVALUES (${cells.map((f) => (f.key && !f.ref ? lit("NEW") : valueOf(f, ids))).join(", ")});` : `INSERT INTO ${t} () VALUES ();`; })() },
    ...(first ? [{ label: "Change a Row", text: `UPDATE ${t}\nSET ${q(first.name)} = ${valueOf(first, ids)}\nWHERE ${row};` }] : []),
    { label: "Delete a Row", text: `DELETE FROM ${t}\nWHERE ${row};` },
  ];
}
