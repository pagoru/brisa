/** Saves each project's problem cache in the app data folder, and tells Settings how well it works. */
import { invoke } from "@tauri-apps/api/core";
import { emptyCache, parse, trim, type Cache, type CacheStats, type Entry } from "./cache";
import { whenQuiet } from "../typing";

const LIMIT = 6_000_000;
const SAVE_AFTER = 5000;

const caches = new Map<string, Cache>();
const dirty = new Map<string, number>();
const stats: CacheStats = { hits: 0, rechecked: 0, entries: 0, loaded: false, savedAt: 0 };
const listeners = new Set<() => void>();
let version = 0;
const changed = () => (version++, listeners.forEach((l) => l()));

export const cacheStats = () => stats;
export const cacheVersion = () => version;
export const onCache = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export const cacheOf = (root: string) => caches.get(root);

/** Reads the saved cache of a project, once, so it can be shown before anything is checked. */
export async function loadCache(root: string): Promise<Cache | undefined> {
  const found = parse(await invoke<string | null>("problems_cache_read", { root }).catch(() => null));
  if (found) caches.set(root, found);
  stats.loaded = !!found;
  stats.entries = Object.keys(found?.files ?? {}).length;
  changed();
  return found;
}

/** Starts the cache of a project from what the scan found. Keeps the entries when the setup is the same. */
export function adoptFingerprint(root: string, fingerprint: string) {
  const old = caches.get(root);
  if (old?.fingerprint === fingerprint) return old;
  const fresh = emptyCache(fingerprint);
  // Old entries stay visible in the store until replaced; they are only not trusted.
  caches.set(root, fresh);
  return fresh;
}

export function remember(root: string, file: string, entry: Entry) {
  const cache = caches.get(root);
  if (!cache) return;
  cache.files[file] = entry;
  stats.rechecked++;
  stats.entries = Object.keys(cache.files).length;
  scheduleSave(root);
  changed();
}

export function forget(root: string, keep: Set<string>) {
  const cache = caches.get(root);
  if (!cache) return;
  let removed = false;
  for (const file of Object.keys(cache.files)) if (!keep.has(file)) (delete cache.files[file], (removed = true));
  if (removed) scheduleSave(root);
}

export function countHits(n: number) {
  stats.hits += n;
  changed();
}

/** Writes later, in one batch, and never while someone is typing. */
function scheduleSave(root: string) {
  if (dirty.has(root)) return;
  dirty.set(root, window.setTimeout(() => whenQuiet(`problems-cache:${root}`, () => void save(root)), SAVE_AFTER));
}

export async function save(root: string) {
  clearTimeout(dirty.get(root));
  dirty.delete(root);
  const cache = caches.get(root);
  if (!cache?.fingerprint) return;
  try {
    await invoke("problems_cache_write", { root, data: JSON.stringify(trim(cache, LIMIT)) });
    stats.savedAt = Date.now();
    changed();
  } catch {
    // Not saving only means the next open checks again.
  }
}

/** Saves what is waiting, as the project closes or the window goes away. */
export const flush = (root: string) => (dirty.has(root) ? save(root) : Promise.resolve());
export const flushAll = () => Promise.all([...dirty.keys()].map(save));

export function dropCache(root: string) {
  clearTimeout(dirty.get(root));
  dirty.delete(root);
  caches.delete(root);
}

/** Settings > Editor > Clear problems cache: forgets everything saved, and what is held now. */
export async function clearSaved() {
  for (const root of dirty.keys()) clearTimeout(dirty.get(root));
  dirty.clear();
  for (const [root, cache] of caches) caches.set(root, emptyCache(cache.fingerprint));
  Object.assign(stats, { hits: 0, rechecked: 0, entries: 0, loaded: false, savedAt: 0 });
  const freed = await invoke<number>("problems_cache_clear").catch(() => 0);
  changed();
  return freed;
}

window.addEventListener("beforeunload", () => void flushAll());
