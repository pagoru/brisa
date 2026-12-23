/**
 * Worker: runs one call of the project, where any `Deno.openKv` gives the database that shows. Also works out what the
 * project's code gives to `Deno.openKv`, when that takes running it.
 */
import { Failure, failureOf, wrong } from "../krv/failure.ts";
import { short } from "./entries.ts";
import { kindOf, textOf } from "./value.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
export type Start = { /** A file, or the address of a remote one. */ path: string; token?: string; /** Why nothing may change it. */ fixed: string };
type Used = Record<string, "read" | "changed">;
let start: Start;
let kv: Deno.Kv;
/** The most rows that an answer shows. */
const MOST = 2000;

/** The database for a call: notes what it uses, and stops before the first change unless it may write. */
function guarded(write: boolean, used: Used): Deno.Kv {
  const use = (key: unknown, how: "read" | "changed") => { const name = Array.isArray(key) ? key.length ? String(key[0]) : "all" : ""; if (name && used[name] !== "changed") used[name] = how; };
  const may = (call: string) => {
    if (start.fixed) wrong(start.fixed);
    if (!write) throw new Failure({ kind: "writes", call });
  };
  const atomic = () => {
    const op = kv.atomic(), touched: unknown[] = [];
    const it: Any = new Proxy(op, { get: (_, k: string) => {
      const own = (op as Any)[k];
      if (typeof own !== "function") return own;
      if (k === "commit") return () => { if (touched.length) may("atomic"); for (const key of touched) use(key, "changed"); return op.commit(); };
      return (...a: Any[]) => {
        if (k === "mutate") touched.push(...a.map((m) => m.key)); else if (k === "check") a.forEach((c) => use(c.key, "read")); else touched.push(a[0]);
        own.apply(op, a);
        return it;
      };
    } });
    return it;
  };
  return new Proxy(kv, { get: (_, k) => {
    const own = (kv as Any)[k];
    if (typeof own !== "function") return own;
    if (k === "atomic") return atomic;
    // Others may still use it, and what waits in the queue is for the app.
    if (k === "close" || k === Symbol.dispose) return () => {};
    if (k === "listenQueue") return () => new Promise(() => {});
    return (...a: Any[]) => {
      if (k === "set" || k === "delete" || k === "enqueue") { may(k); use(k === "enqueue" ? ["queue"] : a[0], "changed"); }
      else if (k === "getMany" || k === "watch") for (const key of a[0]) use(key, "read");
      else if (k === "list") use(a[0].prefix ?? a[0].start, "read");
      else use(a[0], "read");
      return own.apply(kv, a);
    };
  } });
}

const cell = (v: unknown) => (v === undefined || typeof v === "string" || typeof v === "boolean" || Number.isFinite(v) ? v : short(v));
const isEntry = (v: Any) => kindOf(v) === "object" && "key" in v && "versionstamp" in v;
/** An entry reads as in the list: its key and then its fields. */
function row(v: Any): Record<string, unknown> {
  if (kindOf(v) !== "object") return { value: cell(v) };
  const cells = (o: object) => Object.entries(o).map(([k, x]) => [k, cell(x)]);
  if (!isEntry(v)) return Object.fromEntries(cells(v));
  return { key: short(v.key), ...(kindOf(v.value) === "object" ? Object.fromEntries(cells(v.value).filter(([k]) => k !== "key")) : { value: cell(v.value) }) };
}

const methods: Record<string, (a: Any) => Any> = {
  start: async (a: Start) => {
    start = a;
    if (a.token) Deno.env.set("DENO_KV_ACCESS_TOKEN", a.token);
    kv = await Deno.openKv(a.path);
    if (a.token) Deno.env.delete("DENO_KV_ACCESS_TOKEN");
  },
  path: async ({ url }) => {
    const value = await (await import(url)).default;
    return value instanceof URL ? value.href : typeof value === "string" ? value : null;
  },
  run: async ({ url, write }: { url: string; write: boolean }) => {
    const log: string[] = [], used: Used = {}, at = performance.now();
    const json = (v: unknown) => textOf(v, 76);
    const print = (...a: unknown[]) => void log.push(a.map((x) => (typeof x === "string" ? x : x instanceof Error ? x.message : json(x))).join(" "));
    Object.assign(console, { log: print, info: print, warn: print, error: print, debug: print });
    Object.defineProperty(Deno, "openKv", { value: () => Promise.resolve(guarded(write, used)), configurable: true, writable: true });
    let value = (await import(url)).default;
    // As `kv.list(…)` gives them.
    if (typeof value?.[Symbol.asyncIterator] === "function") {
      const all = [];
      for await (const e of value) if (all.push(e) >= MOST) break;
      value = all;
    }
    const missing = isEntry(value) && value.versionstamp === null;
    const rows = value === undefined || value === null || missing ? [] : (Array.isArray(value) ? value : [value]).slice(0, MOST).map(row), text = json(value);
    return {
      rows, json: text.length > 2e6 ? `${text.slice(0, 2e6)}\n…` : text, took: Math.max(1, Math.round(performance.now() - at)), log, used,
      empty: value === undefined ? (log.length ? "Done. See Console." : "Done, with no answer.") : missing ? "There is no such entry." : rows.length ? "" : "No entries.",
    };
  },
};

// deno-lint-ignore no-explicit-any
const self = globalThis as any;
self.onmessage = async ({ data: { id, method, args } }: { data: { id: number; method: string; args: Any } }) => {
  try {
    self.postMessage({ id, value: await methods[method](args) ?? null });
  } catch (e) {
    self.postMessage({ id, error: failureOf(e) });
  }
};
// A call may leave a promise that fails later: it is not the worker's end.
self.addEventListener("unhandledrejection", (e: Any) => e.preventDefault());
