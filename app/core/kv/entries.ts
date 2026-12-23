/** Reads and writes the entries of an open database, and works out from the data what Deno KV does not know: which entries belong together. */
import { serialize } from "node:v8";
import { wrong } from "../krv/failure.ts";
import { countOf, factsOf, type Node, nodeOf, type Tree, treeOf } from "./file.ts";
import { isUlid, isUuid, tag, ulid } from "./ids.ts";
import { type Key, keyOf, type Kind, kindOf, textOf, U64, valueOf } from "./value.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
/** `file` is where it is, unless it is remote. */
export type Db = { kv: Deno.Kv; file?: string; rules?: { at: number; found: Rule[] } };
type Entry = Deno.KvEntry<Any>;
/** The entries `[...index, value[field]]` lead to `[...of, id]`: they have its id as their value, or with `whole` all of it. */
export type Rule = { index: Key; of: Key; field: string; whole: boolean };

export type Page = { prefix: string; filter: string; reverse: boolean; offset: number };
export const PAGE = 100;
/** The most that is read at once to look for something. */
const MANY = 100_000, REMOTE = 2000;
const ROOM = 65536;

const same = (a: unknown, b: unknown) => textOf(a) === textOf(b);
const isObject = (v: unknown): v is Record<string, unknown> => kindOf(v) === "object";
export const sizeOf = (v: unknown) => (v instanceof U64 ? 8 : v instanceof Uint8Array ? v.length : serialize(v).length);
/** On one line, and cut when it is long. */
export function short(v: unknown, most = 240): string {
  if (v instanceof Uint8Array && v.length > 24) return `new Uint8Array([${v.slice(0, 12).join(", ")}, …])`;
  const text = textOf(typeof v === "string" ? v.slice(0, most + 1) : v);
  return text.length > most ? `${text.slice(0, most)}…` : text;
}

export async function tree(db: Db, prefix: Key): Promise<Tree> {
  if (db.file) return treeOf(db.file, prefix);
  const nodes = new Map<string, Node>();
  let read = 0;
  for await (const { key } of db.kv.list({ prefix }, { limit: REMOTE, batchSize: 500 })) {
    read++;
    const own = key.slice(0, prefix.length + 1) as Key, fresh = nodeOf(own), node = nodes.get(fresh.prefix) ?? fresh;
    nodes.set(fresh.prefix, node);
    node.count++;
    if (key.length === own.length) node.entry = true;
    if (key.length > own.length + 1) node.deeper = true;
  }
  return { nodes: [...nodes.values()].slice(0, 50), more: Math.max(0, nodes.size - 50), cut: read === REMOTE };
}

/** What the user wrote in the box of the filter, as `value.total > 50`. */
function testOf(filter: string): ((e: Entry) => unknown) | undefined {
  if (!filter.trim()) return;
  try { return (0, eval)(`({ key, value, versionstamp }) => (${filter}\n)`); } catch (e) { return wrong(`filter: ${(e as Error).message}`); }
}

/** What the grid shows of a field. Long ones are cut, and then they are not changed there. */
const FIELD = 2000;
const field = (v: unknown) => { const text = textOf(v), cut = text.length > FIELD; return { text: cut ? short(v, FIELD) : text, kind: kindOf(v), ...(cut && { cut }) }; };

export async function list(db: Db, page: Page) {
  const prefix = keyOf(page.prefix, true), test = testOf(page.filter), at = performance.now(), got: Entry[] = [];
  // One that the filter cannot read, as when a value has no such field, does not fit.
  const fits = (e: Entry) => { try { return !test || !!test(e); } catch { return false; } };
  for await (const e of db.kv.list<Any>({ prefix }, { reverse: page.reverse, limit: test ? undefined : page.offset + PAGE + 1 })) {
    if (fits(e) && got.push(e) > page.offset + PAGE) break;
  }
  const shown = got.slice(page.offset, page.offset + PAGE), facts = db.file ? factsOf(db.file, shown.map((e) => e.key as Key)) : undefined;
  const indexes = Object.fromEntries((await rulesOf(db)).filter((r) => same(r.of, prefix)).map((r) => [r.field, r.index.map((p) => (typeof p === "string" ? p : textOf(p))).join(", ")]));
  return {
    entries: shown.map((e, i) => ({
      key: textOf(e.key), rest: e.key.slice(prefix.length).map((p) => textOf(p)).join(", "), kind: kindOf(e.value), value: short(e.value),
      size: facts ? facts[i].size : sizeOf(e.value), expires: facts ? facts[i].expires : null, version: e.versionstamp,
      ...(isObject(e.value) && { fields: Object.fromEntries(Object.entries(e.value).map(([k, v]) => [k, field(v)])) }),
    })),
    more: got.length > page.offset + PAGE, took: Math.max(1, Math.round(performance.now() - at)), indexes,
  };
}

const IMAGES: [string, number[]][] = [["png", [0x89, 0x50, 0x4e, 0x47]], ["jpeg", [0xff, 0xd8, 0xff]], ["gif", [0x47, 0x49, 0x46, 0x38]], ["webp", [0x52, 0x49, 0x46, 0x46]]];
export async function get(db: Db, text: string) {
  const key = keyOf(text), { value, versionstamp } = await db.kv.get<Any>(key);
  if (versionstamp === null) return null;
  const image = value instanceof Uint8Array && IMAGES.find(([, head]) => head.every((b, i) => value[i] === b))?.[0];
  const facts = db.file ? factsOf(db.file, [key])[0] : { size: sizeOf(value), expires: null };
  return { key: textOf(key), value: textOf(value, 72), kind: kindOf(value), ...facts, version: versionstamp, ...(image && { image: `data:image/${image};base64,${value.toBase64()}` }) };
}

/** Which entries lead to others, from a few of each kind. */
export async function rulesOf(db: Db): Promise<Rule[]> {
  if (db.rules && Date.now() - db.rules.at < 30_000) return db.rules.found;
  const groups = new Map<string, { of: Key; entries: Entry[] }>();
  for (const { prefix } of (await tree(db, [])).nodes) {
    if (prefix === '["__krv"]') continue;
    for await (const e of db.kv.list<Any>({ prefix: keyOf(prefix) }, { limit: 200 })) {
      const of = e.key.slice(0, -1) as Key, name = textOf(of), g = groups.get(name) ?? { of, entries: [] };
      if (groups.size < 300 || groups.has(name)) groups.set(name, g), g.entries.push(e);
    }
  }
  const all = [...groups.values()].filter((g) => g.entries.length > 1), owners = all.filter((g) => isObject(g.entries[0].value)).sort((a, b) => b.entries.length - a.entries.length).slice(0, 20), found: Rule[] = [];
  for (const g of all.slice(0, 100)) for (const o of owners) {
    if (o === g) continue;
    const some = g.entries.slice(0, 5), hits = new Map<string, number>();
    for (const { key, value } of some) {
      const last = key.at(-1), whole = isObject(value);
      if (whole ? !Object.values(value).includes(last) : !/^(string|number|bigint)$/.test(typeof value)) continue;
      const ids = whole ? Object.values(value).filter((v) => v !== last && /^(string|number|bigint)$/.test(typeof v)).slice(0, 5) : [value];
      for (const id of ids) {
        const owner = (await db.kv.get<Any>([...o.of, id])).value;
        if (!isObject(owner) || (whole && !same(owner, value))) continue;
        for (const [name, v] of Object.entries(owner)) if (v === last) { const k = `${whole} ${name}`; hits.set(k, (hits.get(k) ?? 0) + 1); }
        break;
      }
    }
    // One alone may be chance, and so may a few of many.
    for (const [k, n] of hits) if (n > 1 && n > some.length / 2) found.push({ index: g.of, of: o.of, field: k.slice(k.indexOf(" ") + 1), whole: k.startsWith("true ") });
  }
  db.rules = { at: Date.now(), found };
  return found;
}

/** Adds to a commit what changes in the entries that lead to one. */
async function keepInStep(db: Db, op: Deno.AtomicOperation, old: { key: Key; value: Any } | undefined, key: Key, value: Any, expireIn?: number) {
  const id = key.at(-1), of = key.slice(0, -1);
  for (const r of await rulesOf(db)) {
    if (!same(r.of, of)) continue;
    const mine = old && same(old.key.slice(0, -1), of) ? old : undefined;
    const before = isObject(mine?.value) ? mine.value[r.field] : undefined, after = isObject(value) ? value[r.field] : undefined, moved = before !== after;
    const part = (v: unknown): v is Deno.KvKeyPart => /^(string|number|bigint|boolean)$/.test(typeof v);
    /** It is there, and it is of this entry. */
    const own = (e: Deno.KvEntryMaybe<Any>) => e.versionstamp !== null && !!mine && (r.whole ? same(e.value, mine.value) : e.value === mine.key.at(-1));
    if (part(after) && (moved || !same(mine?.key, key) || r.whole)) {
      const there = await db.kv.get<Any>([...r.index, after]);
      if (there.versionstamp !== null && !own(there)) {
        // It was not in step before either.
        if (!moved && mine) continue;
        wrong(`${textOf(there.key)} is taken by another entry.`);
      }
      if (there.versionstamp === null && !moved && mine) continue;
      op.check(there).set(there.key, r.whole ? value : id, { expireIn });
    }
    if (part(before) && moved) {
      const there = await db.kv.get<Any>([...r.index, before]);
      if (own(there)) op.check(there).delete(there.key);
    }
  }
}
const commit = async (op: Deno.AtomicOperation, why: string) => { if (!(await op.commit()).ok) wrong(why); };
const fits = (value: unknown) => {
  if (value === undefined) wrong("Deno KV keeps no undefined. Use null.");
  const size = sizeOf(value);
  if (size > ROOM) wrong(`This value takes ${Math.ceil(size / 1024)} KiB. Deno KV takes up to 64 KiB.`);
};
/** What is left of the time of an entry. */
const left = (expires: number | null) => (expires === null ? undefined : Math.max(1, expires - Date.now()));

export type Save = {
  /** What it was called, or nothing when it is new. */
  old?: string;
  key: string;
  value: string;
  /** Without it, the entry keeps the time that it has. */
  expires?: number | null;
  /** Fails when the entry is not this version any more. */
  version: string | null;
};
export async function save(db: Db, { old: from, key: text, value: source, expires, version }: Save, step: boolean) {
  const key = keyOf(text), value = valueOf(source), was = from === undefined ? undefined : keyOf(from), moved = !!was && !same(was, key), op = db.kv.atomic(), changed = "Something else changed this entry since it was read.";
  fits(value);
  if (typeof expires === "number" && expires <= Date.now()) wrong("That time has passed.");
  const before = was && await db.kv.get<Any>(was);
  if (before && before.versionstamp !== version) wrong(changed);
  if (before) op.check(before);
  if (!was || moved) {
    if ((await db.kv.get(key)).versionstamp !== null) wrong(`${textOf(key)} is already there.`);
    op.check({ key, versionstamp: null });
  }
  const until = expires !== undefined ? expires : was && db.file ? factsOf(db.file, [was])[0].expires : null, expireIn = left(until);
  if (step) await keepInStep(db, op, before && { key: before.key as Key, value: before.value }, key, value, expireIn);
  if (was && moved) op.delete(was);
  await commit(op.set(key, value, { expireIn }), changed);
  return { key: textOf(key) };
}

/** Text of the grid as the kind that the field had. */
function typed(name: string, old: unknown, cell: string): unknown {
  switch (kindOf(old)) {
    case "string": return cell;
    case "number": return cell.trim() && !Number.isNaN(Number(cell)) ? Number(cell) : wrong(`${name} was a number, and "${cell}" is not. The entry below takes any value.`);
    case "boolean": return /^(true|false)$/.test(cell) ? cell === "true" : wrong(`${name} is true or false.`);
    case "bigint": try { return BigInt(cell.trim().replace(/n$/, "")); } catch { return wrong(`${name} is a whole number.`); }
    default: return old === undefined ? cell : valueOf(cell);
  }
}
/** Fields of objects, as text. All or nothing. */
export async function cells(db: Db, changes: { key: string; version: string; cells: Record<string, string | null> }[], step: boolean) {
  if (changes.length > 50) wrong("Save up to 50 entries at a time.");
  const op = db.kv.atomic(), changed = "Something else changed these entries since they were read. Nothing was saved.";
  for (const { key: text, version, cells } of changes) {
    const key = keyOf(text), e = await db.kv.get<Any>(key);
    if (e.versionstamp !== version || !isObject(e.value)) wrong(changed);
    const value: Any = { ...e.value };
    for (const [name, cell] of Object.entries(cells)) {
      if (cell === null) delete value[name];
      else value[name] = typed(name, value[name], cell);
    }
    fits(value);
    const expireIn = left(db.file ? factsOf(db.file, [key])[0].expires : null);
    op.check(e);
    if (step) await keepInStep(db, op, { key, value: e.value }, key, value, expireIn);
    op.set(key, value, { expireIn });
  }
  await commit(op, changed);
}

export async function remove(db: Db, keys: Deno.KvKey[]) {
  for (let i = 0; i < keys.length; i += 500) {
    const op = db.kv.atomic();
    for (const key of keys.slice(i, i + 500)) op.delete(key);
    await op.commit();
  }
}
export async function clear(db: Db, prefix: Key) {
  let gone: Deno.KvKey[] = [], n = 0;
  for await (const { key } of db.kv.list({ prefix }, { batchSize: 500 })) {
    n++;
    if (gone.push(key) === 500) await remove(db, gone), gone = [];
  }
  await remove(db, gone);
  return n;
}
export async function count(db: Db, prefix: Key): Promise<number | null> {
  return db.file ? await Promise.resolve(countOf(db.file, prefix)) : null;
}

/** Other entries with the last part of a key in their own key or value. */
export async function related(db: Db, text: string) {
  const key = keyOf(text), id = key.at(-1)!, mine = (await db.kv.get<Any>(key)).value, found: { key: string; index: boolean; where: string }[] = [], numeric = typeof id === "number" || typeof id === "bigint";
  if (typeof id === "string" ? id.length < 3 : !numeric) return { found, cut: false };
  const has = (v: unknown): boolean => v === id || (Array.isArray(v) ? v.some(has) : v instanceof Set ? [...v].some(has) : isObject(v) && Object.values(v).some(has));
  /** The field with it. A number is an id only where a field says so. */
  const fieldOf = (v: unknown) => (isObject(v) ? Object.entries(v).find(([k, x]) => has(x) && (!numeric || /id$|ids$/i.test(k)))?.[0] : !numeric && has(v) ? "its value" : undefined);
  let read = 0;
  const until = performance.now() + 3000;
  for await (const e of db.kv.list<Any>({ prefix: [] }, { batchSize: 500 })) {
    if (++read > (db.file ? MANY : REMOTE) || performance.now() > until) return { found, cut: true };
    if (e.key[0] === "__krv" || same(e.key, key)) continue;
    const name = textOf(e.key), index = e.value === id || (isObject(mine) && isObject(e.value) && Object.values(mine).includes(e.key.at(-1)) && same(mine, e.value));
    if (index) found.unshift({ key: name, index, where: "finds it" });
    // An entry that finds another one belongs to it.
    else if (typeof mine === "string" && mine.length > 2 && e.key.length > 1 && e.key.at(-1) === mine) found.push({ key: name, index, where: "it finds this" });
    else if (e.key.includes(id as Any)) found.push({ key: name, index, where: "in its key" });
    else { const at = fieldOf(e.value); if (at) found.push({ key: name, index, where: `in ${at}` }); }
    if (found.length >= 200) return { found, cut: true };
  }
  return { found, cut: false };
}

/** A new entry like the others of a prefix: with an id of the same kind, and their fields. `full` keeps their values. */
async function made(db: Db, others: Entry[], prefix: Key, one: Entry | undefined, full: boolean, blankIndexes: boolean) {
  if (!one) return { key: prefix.length ? [...prefix, ""] as Key : ["name", "id"] as Key, value: {} as unknown };
  const last = one.key.at(-1)!;
  const id = typeof last === "number" ? Math.max(...others.map((e) => Number(e.key.at(-1)) || 0)) + 1 : typeof last === "bigint" ? last + BigInt(others.length)
    : isUlid(last) ? ulid() : isUuid(last) ? crypto.randomUUID() : full && typeof last === "string" ? `${last}-${tag()}` : "";
  const found = (await rulesOf(db)).filter((r) => same(r.of, one.key.slice(0, -1))).map((r) => r.field);
  const blank = (v: unknown, name = ""): unknown => {
    if (v === last) return id;
    if (full) return blankIndexes && found.includes(name) && typeof v === "string" ? `${tag()}-${v}` : name === "createdAt" && v instanceof Date ? new Date() : v;
    switch (kindOf(v)) {
      case "date": return new Date();
      case "string": return "";
      case "number": return 0;
      case "boolean": return false;
      case "bigint": return 0n;
      case "counter": return new U64(0n);
      case "array": return [];
      case "object": return {};
      default: return v;
    }
  };
  return { key: [...one.key.slice(0, -1), id] as Key, value: isObject(one.value) ? Object.fromEntries(Object.entries(one.value).map(([k, v]) => [k, blank(v, k)])) : blank(one.value) };
}
const others = (db: Db, prefix: Key) => Array.fromAsync(db.kv.list<Any>({ prefix }, { limit: 200, reverse: true }));
export async function draft(db: Db, text: string, like?: string) {
  const prefix = keyOf(text, true), all = await others(db, prefix), one = like ? await db.kv.get<Any>(keyOf(like)) as Entry : all[0], d = await made(db, all, prefix, one, !!like, false);
  return { key: textOf(d.key), value: textOf(d.value, 72), like: one ? textOf(one.key) : "" };
}
/** Adds made-up entries, with the ones that lead to them. */
export async function fill(db: Db, text: string, count: number) {
  const prefix = keyOf(text), all = await others(db, prefix);
  if (!all.length) wrong(`There is no entry in ${text} to make others like.`);
  for (let i = 0; i < count; i++) {
    const one = all[Math.floor(Math.random() * all.length)], { key, value } = await made(db, all, prefix, one, true, true), op = db.kv.atomic();
    if (isObject(value)) for (const [k, v] of Object.entries(value)) if (typeof v === "number" && !key.includes(v) && !/id$/i.test(k)) value[k] = Math.round(v * (0.5 + Math.random()) * (Number.isInteger(v) ? 1 : 100)) / (Number.isInteger(v) ? 1 : 100);
    await keepInStep(db, op, undefined, key, value);
    await commit(op.check({ key, versionstamp: null }).set(key, value), "Something else added this entry.");
    all.push({ key, value, versionstamp: "" });
  }
  return count;
}

export type Check = { name: string; state: "good" | "bad" | "off"; text: string; rows: { key: string; text: string }[] };
const A: Partial<Record<Kind, string>> = { string: "a text", number: "a number", array: "a list", object: "an object", null: "nothing", bytes: "bytes" };
const say = (k: Kind) => A[k] ?? `a ${k}`;
/** Reads everything and changes nothing. */
export async function test(db: Db): Promise<Check[]> {
  type Line = { key: Key; parts: Kind[]; fields?: Record<string, Kind> };
  const at = performance.now(), groups = new Map<string, Line[]>(), big: Check["rows"] = [], lost: Check["rows"] = [], rules = await rulesOf(db), leads = rules.filter((r) => !r.whole);
  let read = 0, led = 0, cut = false;
  for await (const { key, value } of db.kv.list<Any>({ prefix: [] }, { batchSize: 500 })) {
    if (key[0] === "__krv") continue;
    if (++read > (db.file ? MANY : REMOTE)) { cut = true; break; }
    const own = key as Key, size = sizeOf(value);
    if (size > ROOM * 0.8) big.push({ key: textOf(own), text: `${textOf(own)} takes ${Math.round(size / 1024)} KiB of the 64 KiB that fit.` });
    const lead = own.length > 1 && leads.find((r) => same(r.index, own.slice(0, -1)));
    if (lead) {
      led++;
      if ((await db.kv.get([...lead.of, value])).versionstamp === null) lost.push({ key: textOf(own), text: `${textOf(own)} leads to an entry of ${textOf(lead.of)} that is gone.` });
    }
    if (own.length < 2) continue;
    const g = `${textOf(own[0])} ${own.length}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push({ key: own, parts: own.map(kindOf), ...(isObject(value) && { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, kindOf(v)])) }) });
  }
  const most = (all: Kind[]) => { const n = new Map<Kind, number>(); for (const x of all) n.set(x, (n.get(x) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]; };
  const keys: Check["rows"] = [], shapes: Check["rows"] = [];
  for (const g of groups.values()) {
    for (let i = 1; i < g[0].key.length; i++) {
      const [usual, n] = most(g.map((e) => e.parts[i]));
      if (n < g.length) for (const e of g) if (e.parts[i] !== usual) keys.push({ key: textOf(e.key), text: `${textOf(e.key)} has ${say(e.parts[i])} where ${n} ${n === 1 ? "other has" : "others have"} ${say(usual)}. kv.get finds it only as ${say(e.parts[i])}.` });
    }
    const objects = g.filter((e) => e.fields);
    if (g.length < 4 || objects.length < g.length * 0.8) continue;
    for (const f of new Set(objects.flatMap((e) => Object.keys(e.fields!)))) {
      const kinds = objects.map((e) => e.fields![f] ?? "null"), [usual, n] = most(kinds);
      if (usual !== "null" && n >= objects.length * 0.8) objects.forEach((e, i) => { if (kinds[i] !== usual) shapes.push({ key: textOf(e.key), text: kinds[i] === "null" ? `${textOf(e.key)} has no ${f}.` : `${textOf(e.key)} has ${say(kinds[i])} in ${f}, where ${n} others have ${say(usual)}.` }); });
    }
  }
  const check = (name: string, bad: Check["rows"], text: string): Check => ({ name, state: bad.length ? "bad" : "good", text: bad.length ? `${bad.length} to look at.` : text, rows: bad.slice(0, 5) });
  return [
    { name: "Opens", state: "good", text: `${cut ? `The first ${read - 1}` : read} ${read === 1 ? "entry" : "entries"}, read in ${Math.max(1, Math.round(performance.now() - at))} ms.`, rows: [] },
    check("Keys of the same kind", keys, 'No prefix mixes texts and numbers, which are different keys: 42 is not "42".'),
    check("Values alike", shapes, "Entries of a prefix have the same fields, of the same kinds."),
    leads.length ? check("Entries that find others", lost, `${led} lead to an entry that is there: ${[...new Set(leads.map((r) => textOf(r.index)))].join(", ")}.`) : { name: "Entries that find others", state: "off", text: "There are none.", rows: [] },
    check("Size", big, "No value is near 64 KiB, the most that fits."),
  ];
}
