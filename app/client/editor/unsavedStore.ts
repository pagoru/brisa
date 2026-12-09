/** Paths of the open editors with unsaved text, by project root: the editor tabs and the Project card share it. */
import { useSyncExternalStore } from "react";

const EMPTY = new Set<string>();
const states = new Map<string, Set<string>>();
const listeners = new Set<() => void>();

/** Sets are replaced, never changed, so React sees each change. */
export function setUnsaved(root: string, path: string, unsaved: boolean) {
  const old = states.get(root) ?? EMPTY;
  if (old.has(path) === unsaved) return;
  const next = new Set(old);
  if (unsaved) next.add(path);
  else next.delete(path);
  states.set(root, next);
  listeners.forEach((l) => l());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useUnsaved = (root: string) =>
  useSyncExternalStore(subscribe, () => states.get(root) ?? EMPTY);

/** The unsaved files and every folder above them. */
export function unsavedMarks(root: string, files: Set<string>) {
  const found = new Set<string>();
  for (const path of files) {
    for (let at = path; at.length > root.length; at = at.slice(0, at.lastIndexOf("/"))) found.add(at);
  }
  return found;
}
