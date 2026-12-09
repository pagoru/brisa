/**
 * Problems kept between runs, so that opening a project shows them at once. Pure logic: which cached
 * entries are still true, and how to keep the file small. Reading and writing is in `persist.ts`.
 */
import type { Problem } from "./store";

/** Change when the shape changes: an older file is dropped. */
export const VERSION = 1;

export type Entry = {
  /** Modified time and size of the file when it was checked. */
  stamp: string;
  /** The project files it imports, with their stamps then. */
  deps: Record<string, string>;
  problems: Problem[];
};

export type Cache = { version: number; fingerprint: string; files: Record<string, Entry> };

export const emptyCache = (fingerprint = ""): Cache => ({ version: VERSION, fingerprint, files: {} });

/** Reads what was saved. Anything unusable, or from another version, is nothing. */
export function parse(text: string | null | undefined): Cache | undefined {
  if (!text) return;
  try {
    const found = JSON.parse(text);
    if (found?.version !== VERSION || typeof found.fingerprint !== "string" || typeof found.files !== "object") return;
    return found;
  } catch {
    return;
  }
}

/**
 * Files whose cached problems cannot be trusted now. Every file is stale when the setup changed (`fingerprint`).
 * Else a file is stale when it changed, was deleted, or imports, even through other files, one that did.
 * `now` holds the current stamp of every project file.
 */
export function staleFiles(cache: Cache, fingerprint: string, now: Record<string, string>): Set<string> {
  const names = Object.keys(cache.files);
  if (cache.fingerprint !== fingerprint) return new Set(names);
  const stale = new Set<string>();
  const changed = (file: string, stamp: string) => now[file] === undefined || now[file] !== stamp;
  for (const file of names) if (changed(file, cache.files[file].stamp)) stale.add(file);
  // A file whose import changed since it was checked.
  for (const file of names) {
    const { deps } = cache.files[file];
    if (Object.entries(deps).some(([dep, stamp]) => changed(dep, stamp))) stale.add(file);
  }
  // Dependents of dependents, until nothing new joins.
  for (let grew = true; grew;) {
    grew = false;
    for (const file of names) {
      if (!stale.has(file) && Object.keys(cache.files[file].deps).some((dep) => stale.has(dep))) {
        stale.add(file);
        grew = true;
      }
    }
  }
  return stale;
}

/** The files the scan has to check: those without a cached entry and the stale ones, open files first. */
export function checkOrder(all: string[], cache: Cache, stale: Set<string>, open: Set<string>) {
  const need = all.filter((f) => !cache.files[f] || stale.has(f));
  return [...need.filter((f) => open.has(f)), ...need.filter((f) => !open.has(f))];
}

/** At most `limit` characters once saved: drops files without problems first, as they are the cheapest to find again. */
export function trim(cache: Cache, limit: number): Cache {
  let size = JSON.stringify(cache).length;
  if (size <= limit) return cache;
  const files = { ...cache.files };
  const names = Object.keys(files).sort((a, b) => files[a].problems.length - files[b].problems.length);
  for (const name of names) {
    if (size <= limit) break;
    size -= JSON.stringify(files[name]).length + name.length + 6;
    delete files[name];
  }
  return { ...cache, files };
}

/** What the Settings readout shows. */
export type CacheStats = { hits: number; rechecked: number; entries: number; loaded: boolean; savedAt: number };
