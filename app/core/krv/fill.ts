/** Made-up rows that fit the tables. */
import type { Any, Info, Shape } from "./shape.ts";
import type { Open } from "./engine.ts";
import { wrong } from "./failure.ts";

const NAMES = ["Ivy Chen", "Jonas Berg", "Kira Novak", "Leo Costa", "Maya Haddad", "Nils Vogt", "Olga Petrov", "Paul Mensah"];
const WORDS = ["amber", "birch", "cobalt", "dune", "ember", "fjord", "grove", "harbor"];
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const word = () => pick(WORDS), tail = () => crypto.randomUUID().slice(0, 6), upTo = (n: number) => Math.ceil(Math.random() * n);

function one(f: Info, t: Shape, who: string, ids: Record<string, unknown[]>): unknown {
  const type = f.type.replace(/(\[\]|\{\})+$/, "");
  if (f.ref) return pick(ids[f.ref]);
  if (f.options) return f.plain === "number" ? Number(pick(f.options)) : f.plain === "boolean" ? pick(f.options) === "true" : pick(f.options);
  if (/^email/i.test(type)) return `${who.split(" ")[0].toLowerCase()}-${tail()}@mail.example`;
  if (/^(url|link)/i.test(type)) return `https://mail.example/${tail()}`;
  if (type.startsWith("{ ")) return Object.fromEntries([...type.matchAll(/([\w$]+): (\w+)/g)].map(([, k, v]) => [k, v === "number" ? upTo(9) : v === "boolean" ? true : word()]));
  if (type === "number" || f.plain === "number") return upTo(/total|price|amount/.test(f.name) ? 90 : 9);
  if (type === "bigint") return BigInt(upTo(900));
  if (type === "boolean") return Math.random() < 0.6;
  if (type === "date") return new Date();
  if (f.key || f.stored || t.indexes.some((i) => i.unique && i.fields.includes(f.name))) return `${word()}-${tail()}`;
  return f.name === "name" && /user|author|people|member|customer/.test(t.name) ? who : `${word()} ${word()}`;
}

export async function fill(open: Open, entries: (t: Shape) => AsyncIterable<{ key: Deno.KvKey }>, tables: string[], count: number) {
  const todo = open.shapes.filter((t) => tables.includes(t.name)), ids: Record<string, unknown[]> = {};
  let made = 0;
  while (todo.length) {
    // What others refer to goes first.
    const i = Math.max(0, todo.findIndex((t) => t.fields.every((f) => !f.ref || f.ref === t.name || !todo.some((x) => x.name === f.ref)))), [t] = todo.splice(i, 1);
    for (const f of t.fields) if (f.ref && f.ref !== t.name) {
      ids[f.ref] = [];
      for await (const e of entries(open.shapes.find((s) => s.name === f.ref)!)) ids[f.ref].push(e.key.at(-1));
      if (!ids[f.ref].length && !f.optional) wrong(`${t.name} needs a row of ${f.ref} first.`);
    }
    for (let n = 0; n < (t.single ? 1 : count); n++) {
      const row: Record<string, Any> = {}, who = pick(NAMES);
      for (const f of t.fields) {
        if (f.fixed || (f.key && f.name === "id") || f.type === "id" || (f.optional && Math.random() < 0.4) || (f.ref && !ids[f.ref]?.length)) continue;
        const v = f.type.endsWith("[]") ? [one(f, t, who, ids), one(f, t, who, ids)] : f.type.endsWith("{}") ? { [word()]: one(f, t, who, ids) } : one(f, t, who, ids);
        if (v !== undefined) row[f.name] = v;
      }
      if (t.single) await open.db.set(t.literals, row);
      else await open.db.insert(t.literals, row);
      made++;
    }
  }
  return made;
}
