/** Reads a whole database to tell whether its rows, relations and indexes are right. Changes nothing. */
import type { Any, Info, Shape } from "./shape.ts";
import type { Open } from "./engine.ts";

type Bad = { table: string; where: string; text: string };
type Result = { name: string; state: "good" | "bad" | "off"; text: string; rows: Bad[] };
type Entries = (t: Shape) => AsyncIterable<{ key: Deno.KvKey; value: Any }>;

const fits = (f: Info, v: Any) =>
  f.type.endsWith("[]") ? Array.isArray(v)
  : f.type.endsWith("{}") ? !!v && typeof v === "object"
  : f.options ? f.options.includes(String(v))
  : f.plain === "date" ? v instanceof Date
  : f.plain === "number" || f.plain === "boolean" || f.plain === "bigint" ? typeof v === f.plain
  : f.plain === "string" ? typeof v === "string"
  : true;

export async function check(open: Open, entries: Entries): Promise<Result[]> {
  const at = performance.now(), types: Bad[] = [], refs: Bad[] = [], unique: Bad[] = [], hidden: Bad[] = [];
  const count = { rows: 0, refs: 0, index: 0, hidden: 0 };
  for (const t of open.shapes) {
    const key = t.fields.find((f) => f.key)?.name, seen = new Map<string, Deno.KvKey>(), secret = t.fields.some((f) => /[&]/.test(f.stored));
    const indexed: Record<string, number> = Object.fromEntries(t.indexes.map((i) => [i.name, 0]));
    const bad = (e: { key: Deno.KvKey }) => ({ table: t.name, where: key ? `{ ${key}: ${JSON.stringify(e.key.at(-1))} }` : "" });
    for await (const e of entries(t)) {
      count.rows++;
      const row = bad(e), name = t.single ? t.name : `${t.name} …${String(e.key.at(-1)).slice(-6)}`;
      if (!e.value || typeof e.value !== "object") { types.push({ ...row, text: `${name} is not a row.` }); continue; }
      for (const f of t.fields) {
        const v = e.value[f.name];
        if (v === undefined) { if (!f.optional) types.push({ ...row, text: `${name} has no ${f.name}.` }); continue; }
        if (f.stored && f.stored !== "~") continue;
        if (v === null && /\bnull\b/.test(f.type)) continue;
        if (!fits(f, v)) types.push({ ...row, text: `${name} has ${f.name} ${JSON.stringify(v)?.slice(0, 60)}, which is not ${f.type.replaceAll('"', "")}.` });
        if (f.ref) {
          count.refs++;
          const to = open.shapes.find((s) => s.name === f.ref);
          // With other references in its key, the library checks it: here only the plain ones.
          if (to && to.key.length === to.literals.length + 1 && !(await open.kv.get([...to.literals, v])).value) refs.push({ ...row, text: `${name} refers to a row of ${f.ref} that is gone.` });
        }
      }
      if (secret) {
        count.hidden++;
        await open.db.get(e.key, { deleted: true }).catch((x: Error) => hidden.push({ ...row, text: `${name}: ${x.message}` }));
      }
      for (const i of t.indexes) {
        const values = i.fields.map((f) => e.value[f]);
        if (values.some((v) => v === undefined || v === null)) continue;
        indexed[i.name]++;
        // Encrypted ones are never the same twice, as they are stored.
        if (!i.unique || i.using) continue;
        const id = i.name + JSON.stringify(values), other = seen.get(id);
        if (other) unique.push({ ...row, text: `${name} has the same ${i.fields.join(", ")} as …${String(other.at(-1)).slice(-6)}.` });
        else seen.set(id, e.key);
      }
    }
    for (const i of t.indexes) {
      let have = 0;
      for await (const _ of open.kv.list({ prefix: ["__krv", i.unique ? "uniq" : "idx", t.name, i.name] })) have++;
      count.index += have;
      if (have !== indexed[i.name]) unique.push({ table: t.name, where: "", text: `${t.name}.${i.name} has ${have} entries for ${indexed[i.name]} rows.` });
    }
  }
  const result = (name: string, bad: Bad[], good: string, off = false): Result => ({ name, state: bad.length ? "bad" : off ? "off" : "good", text: bad.length ? `${bad.length} ${bad.length === 1 ? "does" : "do"} not fit.` : good, rows: bad.slice(0, 5) });
  const behind = open.pending.length || open.changed.length;
  return [
    { name: "Opens", state: "good", text: `${count.rows} ${count.rows === 1 ? "row" : "rows"}, read in ${Math.max(1, Math.round(performance.now() - at))} ms.`, rows: [] },
    { name: "Migrations", state: behind ? "bad" : "good", text: behind ? "The project's tables are newer than this database. Run it in Tables." : `All ${open.start.migrations.length} ran.`, rows: [] },
    result("Rows fit their tables", types, "Every row has the fields and types of its table."),
    result("Relations", refs, count.refs ? `${count.refs} references lead to a row.` : "There are none.", !count.refs),
    result("Indexes", unique, count.index ? `${count.index} entries match, and nothing unique is there twice.` : "There are none.", !count.index),
    result("Secrets", hidden, count.hidden ? "Encrypted fields open with the key." : "No field is encrypted.", !count.hidden),
  ];
}
