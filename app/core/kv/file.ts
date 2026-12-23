/** What the file of a local database tells that Deno KV does not, read beside it. */
import { read } from "../krv/disk.ts";
import { after, cut, decode, encode } from "./keys.ts";
import { type Key, textOf } from "./value.ts";

/** Entries whose time is up stay in the file for a while. */
const ALIVE = "(expiration_ms < 0 or expiration_ms > unixepoch('subsec') * 1000)";
type Row = { k: Uint8Array };

/** When each entry expires, or `null`, and what it takes. In the order of `keys`. */
export const factsOf = (path: string, keys: Key[]) => read(path, (db) => {
  const one = db.prepare("select expiration_ms at, length(v) size from kv where k = ?");
  return keys.map((key) => {
    const row = one.get(encode(key)) as { at: number; size: number } | undefined;
    return { expires: row && row.at >= 0 ? row.at : null, size: row?.size ?? 0 };
  });
});

export const countOf = (path: string, prefix: Key) => read(path, (db) => {
  const at = encode(prefix);
  return (db.prepare(`select count(*) n from kv where k > ? and k < ? and ${ALIVE}`).get(at, after(at)) as { n: number }).n;
});
export const expiringOf = (path: string) => read(path, (db) => (db.prepare(`select count(*) n from kv where expiration_ms >= 0 and ${ALIVE}`).get() as { n: number }).n);

/** Whether deno-krv keeps its tables in it. */
export const hasTables = (path: string) => read(path, (db) => { const at = encode(["__krv"]); return !!db.prepare("select 1 from kv where k > ? and k < ? limit 1").get(at, after(at)); });

/** Entries that begin with the same parts. */
export type Node = {
  /** The parts, as text: `["orders", "01J…"]`. */
  prefix: string;
  /** The last part. */
  name: string;
  count: number;
  /** There is an entry with just these parts. */
  entry: boolean;
  /** Its entries have more parts to go into. */
  deeper: boolean;
};
/** `more` are those that are not in the list, and with `cut` there may be others. */
export type Tree = { nodes: Node[]; more: number; cut: boolean };
const SHOWN = 50, COUNTED = 1000;
export const nodeOf = (key: Key): Node => { const last = key.at(-1); return { prefix: textOf(key), name: typeof last === "string" ? last : textOf(last), count: 0, entry: false, deeper: false }; };

/** The next parts after a prefix. It jumps from one to the next, so the size of the database does not matter much. */
export const treeOf = (path: string, prefix: Key): Tree => read(path, (db) => {
  const start = encode(prefix), stop = after(start), n = prefix.length + 1, nodes: Node[] = [];
  const next = db.prepare(`select k from kv where k > ? and k < ? and ${ALIVE} order by k limit 1`);
  const count = db.prepare(`select count(*) n from kv where k >= ? and k < ? and ${ALIVE}`);
  const some = db.prepare(`select k from kv where k >= ? and k < ? and ${ALIVE} order by k limit 200`);
  let more = 0;
  for (let at = start, row; (row = next.get(at, stop) as Row | undefined);) {
    const own = cut(row.k, n), to = after(own);
    at = to;
    if (nodes.length === SHOWN) {
      if (++more === COUNTED) return { nodes, more, cut: true };
      continue;
    }
    const node = nodeOf(decode(own));
    node.count = (count.get(own, to) as { n: number }).n;
    for (const { k } of some.all(own, to) as Row[]) {
      if (k.length === own.length) node.entry = true;
      else if (cut(k, n + 1).length < k.length) { node.deeper = true; break; }
    }
    nodes.push(node);
  }
  return { nodes, more, cut: false };
});
