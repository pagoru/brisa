import { deepStrictEqual as equal, match, ok } from "node:assert";
import type { StorageItem } from "../backend";
import { clearable, clearAllText, leaves, size, storageGroups } from "./storage";

const item = (id: string, bytes: number, more: Partial<StorageItem> = {}): StorageItem =>
  ({ id, path: `~/${id}`, size: bytes, kept: 0, open: 0, pinned: [], used: false, busy: false, ...more });

const found = [
  item("search", 10), item("std", 20), item("problems", 30), item("maps", 0),
  item("scratch", 50, { kept: 5, open: 1 }),
  item("updates", 1000), item("http", 60), item("runs", 70), item("chrome", 80),
  item("server:rust-analyzer", 200, { used: true }), item("server:intelephense", 100),
  item("runtime:node/9.0.0", 1), item("runtime:node/24.11.0", 300, { used: true }),
  item("runtime:deno/2.9.6", 400, { pinned: ["demo"] }), item("runtime:deno/2.9.10", 500),
];
const groups = storageGroups(found, "demo", (id) => id === "rust");
const ids = (list: { id: string }[]) => list.map((it) => it.id);

Deno.test("lists every item once, by name, with the newest version of a runtime first", () => {
  equal(leaves(groups).length, found.length);
  equal(groups[0].rows.map((it) => it.name), ["Package search", "Problems", "Scratch projects", "Standard library index", "TypeScript import maps"]);
  equal(groups[1].rows.map((it) => it.name), ["Language servers", "Runtimes", "Update builds"]);
  equal(groups[1].rows[1].items!.map((it) => it.name), ["Deno 2.9.10", "Deno 2.9.6", "Node 24.11.0", "Node 9.0.0"]);
  equal(groups[1].rows[0].items!.map((it) => it.badge?.[0]), [undefined, "Running"]);
});

Deno.test("clear all keeps pinned and used runtimes, project history and preview data", () => {
  const { caches, downloads } = clearable(groups);
  equal(ids(caches), ["search", "problems", "scratch", "std"]);
  equal(ids(downloads), ["server:intelephense", "server:rust-analyzer", "runtime:deno/2.9.10", "runtime:node/9.0.0", "updates"]);
  match(clearAllText({ caches, downloads }), /Caches, 105 B[\s\S]*Install intelephense and rust-analyzer again/);
});

Deno.test("clear all leaves the update files alone while an update is built", () => {
  const busy = storageGroups([item("updates", 1000, { busy: true })], "demo", () => false);
  equal(clearable(busy), { caches: [], downloads: [] });
});

Deno.test("what cannot be refilled is asked for first", () => {
  for (const it of leaves(groups)) ok(["search", "std", "problems", "maps", "scratch"].includes(it.id) || it.ask, it.id);
});

Deno.test("sizes are short", () => {
  equal([0, 186, 840_000, 42_300_000, 3_260_000_000].map(size), ["0 B", "186 B", "840 KB", "42.3 MB", "3.26 GB"]);
});
