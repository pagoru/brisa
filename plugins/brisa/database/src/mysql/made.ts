/** Made-up rows that fit the tables, to try things with. */
import { failure, said } from "@brisa/parts/database/format";
import { myFill, myNames, type MyField, type MyTableInfo } from "./api";

const pick = <T,>(all: T[]) => all[Math.floor(Math.random() * all.length)];
const WORDS = ["amber", "birch", "cobalt", "dune", "ember", "fjord", "grove", "harbor"];
const PEOPLE = ["Ivy Chen", "Jonas Berg", "Kira Novak", "Leo Costa", "Maya Haddad", "Nils Vogt", "Olga Petrov", "Paul Mensah"];
const DAY = 86_400_000;

/** A value for a column. `undefined` leaves it to the server. */
export function valueOf(f: MyField, table: string, ids: Record<string, string[]>): string | null | undefined {
  if (f.auto || f.fixed || (f.plain === "date" && f.default)) return undefined;
  if (f.ref) return ids[f.ref.table]?.length ? pick(ids[f.ref.table]) : undefined;
  if (f.optional && Math.random() < 0.4) return undefined;
  const tail = Math.floor(Math.random() * 1e6).toString(36), who = pick(PEOPLE), type = f.type.toLowerCase();
  if (f.options && f.plain === "option") return pick(f.options);
  const set = /^set\('((?:[^']|'')*)'/.exec(f.type);
  if (set) return set[1].replaceAll("''", "'");
  switch (f.plain) {
    case "boolean": return Math.random() < 0.6 ? "1" : "0";
    case "number": return type === "year" ? String(2000 + Math.floor(Math.random() * 25)) : f.once ? String(Math.ceil(Math.random() * (/tiny/.test(type) ? 120 : 30_000))) : /decimal|double|float/.test(type) ? (Math.ceil(Math.random() * 90) / 10).toFixed(1) : String(Math.ceil(Math.random() * 20));
    case "date": { const at = new Date(Date.now() - Math.random() * 30 * DAY).toISOString(); return type === "date" ? at.slice(0, 10) : at.slice(0, 19).replace("T", " "); }
    case "json": return JSON.stringify([pick(WORDS)]);
    case "blob": return f.optional || f.default ? undefined : "";
  }
  if (type === "time") return "12:00:00";
  const text = /email/.test(f.name) ? `${who.split(" ")[0].toLowerCase()}-${tail}@mail.example` : f.once ? `${pick(WORDS)}-${tail}` : f.name === "name" && /user|author|people|customer|member/.test(table) ? who : `${pick(WORDS)} ${pick(WORDS)}`;
  const size = Number(/\((\d+)\)/.exec(type)?.[1] ?? 255);
  return f.once && text.length > size ? tail.slice(-size) : text.slice(0, size);
}

/** Those that others refer to go first. */
export function inOrder(all: MyTableInfo[]) {
  const left = [...all], done: MyTableInfo[] = [];
  while (left.length) done.push(...left.splice(Math.max(0, left.findIndex((t) => !t.fields.some((f) => f.ref && f.ref.table !== t.name && left.some((o) => o.name === f.ref!.table)))), 1));
  return done;
}

/** Adds `count` rows to each table. Says how many fit, and why none did in some. */
export async function made(id: string, all: MyTableInfo[], names: string[], count: number) {
  let total = 0;
  const none: string[] = [];
  for (const t of inOrder(all).filter((t) => names.includes(t.name))) {
    const ids: Record<string, string[]> = {};
    for (const f of t.fields) if (f.ref) ids[f.ref.table] ??= (await myNames(id, f.ref.table)).map((r) => r.id);
    const rows = Array.from({ length: count }, () => Object.fromEntries(t.fields.flatMap((f) => { const v = valueOf(f, t.name, ids); return v === undefined ? [] : [[f.name, v]]; })));
    await myFill(id, t.name, rows).then((n) => void (total += n), (e) => void none.push(said(failure(e))));
  }
  return [`${total} ${total === 1 ? "row" : "rows"} added.`, ...none].join(" ");
}
