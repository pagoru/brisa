/** Calls to start from, with a table's own fields and a row that exists. */
import { krvNames, literalOf, type KrvField, type KrvTableInfo } from "./api";

/** A value that fits a field, as code. `ids` are rows of the tables that it refers to. */
function valueOf(f: KrvField, ids: Record<string, string>) {
  if (f.ref) return JSON.stringify(ids[f.ref] ?? "");
  if (f.options) return f.plain === "option" ? JSON.stringify(f.options[0]) : f.options[0];
  if (f.type.endsWith("[]")) return "[]";
  if (f.type.endsWith("{}")) return "{}";
  if (f.plain === "json") return f.type.replace(/\bstring\b/g, '""').replace(/\bnumber\b/g, "0");
  if (f.plain === "number") return "1";
  if (f.plain === "boolean") return "true";
  return JSON.stringify(f.type === "email" ? "new@mail.example" : `new ${f.name}`);
}

/** Each kind of call on a table, by what it does. */
export async function callsOf(id: string, table: KrvTableInfo): Promise<{ label: string; text: string }[]> {
  const ids: Record<string, string> = {};
  for (const name of new Set([table.name, ...table.fields.flatMap((f) => f.ref ?? [])])) ids[name] = await krvNames(id, name).then((rows) => rows[0]?.id ?? "", () => "");
  const at = literalOf(table.name), row = `${at.slice(0, -1)}, ${JSON.stringify(ids[table.name])}]`;
  if (!table.key.some((k) => k.startsWith("{"))) {
    const f = table.fields.find((f) => !f.fixed)!;
    return [{ label: "Read It", text: `await db.get(${at});` }, { label: "Change It", text: `await db.update(${at}, { ${f.name}: ${valueOf(f, ids)} });` }];
  }
  const own = table.fields.filter((f) => !f.fixed && !f.key), first = own.find((f) => f.options) ?? own.find((f) => !f.stored && !f.ref) ?? own[0];
  const other = table.incoming[0], ref = own.find((f) => f.ref);
  const expand = other ? `${other.table.split(".").at(-1)}: { from: ${JSON.stringify(`${other.table}.${other.field}`)} }` : ref ? `${ref.name.replace(/Id$/, "")}: ${JSON.stringify(ref.name)}` : "";
  return [
    { label: "List Rows", text: `await db.list(${at}, { limit: 100, reverse: true });` },
    ...(first ? [{ label: "Find Rows by a Field", text: `await db.list(${at}, { where: { ${first.name}: ${valueOf(first, ids)} } });` }] : []),
    ...(other && expand ? [{ label: `List with Its ${expand.split(":")[0]}`, text: `await db.list(${at}, { expand: { ${expand} }, limit: 100 });` }] : []),
    { label: "Get One Row", text: `await db.get(${row});` },
    { label: "Insert a Row", text: `await db.insert(${at}, {\n${own.filter((f) => !f.optional).map((f) => `  ${f.name}: ${valueOf(f, ids)},\n`).join("")}});` },
    ...(first ? [{ label: "Change a Row", text: `await db.update(${row}, { ${first.name}: ${valueOf(first, ids)} });` }] : []),
    { label: "Delete a Row", text: `await db.delete(${row});` },
  ];
}
