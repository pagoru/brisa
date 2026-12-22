/** Project history, kept for the whole app: pinned first, then most recently shown. */
import { useEffect, useSyncExternalStore, useState } from "react";
import { missingFolders } from "./backend";
import { folderPaths } from "./folderPath";

const RECENT = "brisa.recentProjects";
const PINNED = "brisa.pinnedProjects";
const LIMIT = 20;

export type Recent = { path: string; pinned: boolean; missing: boolean };

const read = (key: string) => folderPaths(JSON.parse(localStorage.getItem(key) ?? "[]"));
const listeners = new Set<() => void>();
let version = 0;

function write(key: string, paths: string[]) {
  localStorage.setItem(key, JSON.stringify(paths));
  version++;
  listeners.forEach((changed) => changed());
}

/** Folders of the projects in the history. */
export const recentPaths = (): string[] => read(RECENT);

export function remember(path: string) {
  const pinned = read(PINNED);
  let unpinned = 0;
  const all = [path, ...read(RECENT).filter((p) => p !== path)];
  write(RECENT, all.filter((p) => pinned.includes(p) || ++unpinned <= LIMIT));
}

export function forget(path: string) {
  write(PINNED, read(PINNED).filter((p) => p !== path));
  write(RECENT, read(RECENT).filter((p) => p !== path));
}

export function togglePin(path: string) {
  const pinned = read(PINNED);
  write(PINNED, pinned.includes(path) ? pinned.filter((p) => p !== path) : [...pinned, path]);
}

const subscribe = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};

export function useRecent(): Recent[] {
  const seen = useSyncExternalStore(subscribe, () => version);
  const [missing, setMissing] = useState<string[]>([]);

  useEffect(() => {
    const check = () => void missingFolders(read(RECENT)).then(setMissing, () => {});
    check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [seen]);

  const pinned = read(PINNED);
  return read(RECENT)
    .map((path) => ({ path, pinned: pinned.includes(path), missing: missing.includes(path) }))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
}
