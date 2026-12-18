/**
 * The files opened last in each project, most recent first, for the Recent Files popup. Kept in the app's
 * local storage with paths relative to the project, so they survive a restart.
 */
import { renamed } from "./rename";
import { searchFiles, type Found } from "./search";

const KEY = "brisa.recentFiles:";
/** Files kept per project. */
const MAX = 50;

/** `list` with `path` in front. */
export const withRecent = (list: string[], path: string) => [path, ...list.filter((p) => p !== path)].slice(0, MAX);

/** `list` after the file or folder `from` became `to`. */
export const withRenamed = (list: string[], from: string, to: string) =>
  [...new Set(list.map((path) => renamed(path, from, to)))];

/** The files that match what is typed. They stay in order of use, unlike in the other searches. */
export function filterRecent(list: string[], query: string): Found[] {
  const found = new Map(searchFiles(list, query, list.length).map((it) => [it.path, it]));
  return list.flatMap((path) => found.get(path) ?? []);
}

/** The row chosen at first: the file before the current one, so Enter goes back to it. */
export const firstChoice = (list: string[], current: string, query: string) =>
  !query && list.length > 1 && list[0] === current ? 1 : 0;

/** `path` inside `root`, or nothing for a file elsewhere, such as settings.json. */
export const relative = (root: string, path: string) => (path.startsWith(`${root}/`) ? path.slice(root.length + 1) : "");

export function recentFiles(root: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY + root) ?? "[]");
    return Array.isArray(saved) ? saved.filter((path) => typeof path === "string") : [];
  } catch {
    return [];
  }
}

const write = (root: string, list: string[]) => localStorage.setItem(KEY + root, JSON.stringify(list));

/** The editor of `path` came to the front. */
export function rememberFile(root: string, path: string) {
  const file = relative(root, path);
  if (file) write(root, withRecent(recentFiles(root), file));
}

export const renameRecent = (root: string, from: string, to: string) =>
  write(root, withRenamed(recentFiles(root), relative(root, from), relative(root, to)));

/** A temporary project was saved as a real one. */
export function moveRecent(from: string, to: string) {
  write(to, recentFiles(from));
  localStorage.removeItem(KEY + from);
}
