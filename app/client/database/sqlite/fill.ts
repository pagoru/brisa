/** Made-up rows that fit the tables. */
import { inOrder, type Field, type Model } from "./model";

const pick = <T,>(all: T[]) => all[Math.floor(Math.random() * all.length)];
const WORDS = ["amber", "birch", "cobalt", "dune", "ember", "fjord", "grove", "harbor"];
const NAMES = ["Ivy Chen", "Jonas Berg", "Kira Novak", "Leo Costa", "Maya Haddad", "Nils Vogt", "Olga Petrov", "Paul Mensah"];

function valueOf(table: string, f: Field, who: string, tail: string, ids: Record<string, string[]>) {
  if (f.kind === "ref") return pick(ids[f.ref!] ?? []) ?? null;
  if (f.kind === "choice") return pick(f.options!);
  if (f.kind === "boolean") return Math.random() < 0.6 ? "1" : "0";
  if (f.kind === "date") return new Date(Date.now() - Math.random() * 30 * 86400000).toISOString().slice(0, 19).replace("T", " ");
  // Wide enough that what may only be there once seldom is.
  if (f.kind === "integer") return String(Math.ceil(Math.random() * (f.key || f.index === "unique" ? 1e9 : 20)));
  if (f.kind === "real") return String(Math.ceil(Math.random() * 900) / 10);
  if (f.kind === "json") return JSON.stringify([pick(WORDS)]);
  if (/e-?mail/i.test(f.name)) return `${who.split(" ")[0].toLowerCase()}-${tail}@mail.example`;
  if (f.key || f.index === "unique") return `${pick(WORDS)}-${tail}`;
  return f.name === "name" && /user|author|people|person|customer/i.test(table) ? who : `${pick(WORDS)} ${pick(WORDS)}`;
}

/** Adds rows to the tables, the ones that others refer to first. Answers how many. */
export async function fillFor(m: Model, tables: string[], count: number, idsOf: (table: string) => Promise<string[]>, add: (table: string, rows: Record<string, string | null>[]) => Promise<number>) {
  let total = 0;
  for (const t of inOrder(m).filter((t) => tables.includes(t.name) && !t.module)) {
    const ids: Record<string, string[]> = {};
    for (const f of t.fields) if (f.kind === "ref") ids[f.ref!] ??= await idsOf(f.ref!);
    // More than asked for: a value that may only be there once, or that a rule does not take, is left out.
    const rows = Array.from({ length: count * 6 }, () => {
      const who = pick(NAMES), tail = Math.random().toString(36).slice(2, 8), row: Record<string, string | null> = {};
      for (const f of t.fields) {
        const number = f.key && f.kind === "integer" && t.fields.filter((x) => x.key).length === 1;
        if (number || f.generated || (f.optional && Math.random() < 0.4) || (f.default !== undefined && f.kind === "date")) continue;
        // Brisa does not make up bytes.
        if (f.kind === "blob") { if (!f.optional && f.default === undefined) row[f.name] = ""; continue; }
        row[f.name] = valueOf(t.name, f, who, tail, ids);
      }
      return row;
    });
    total += await add(t.name, rows);
  }
  return total;
}
