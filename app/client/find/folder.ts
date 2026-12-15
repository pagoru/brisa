/** The folder both searches are limited to, remembered per project until cleared. */
import { useEffect, useState } from "react";

const KEY = "brisa.searchFolder:";
const CHANGED = "brisa:search-folder";

/** Without slashes at the ends; "" for the whole project. */
export const cleanFolder = (folder: string) => folder.trim().replace(/^\/+|\/+$/g, "");

/** Whether a project path (relative) is inside the folder. */
export const inFolder = (path: string, folder: string) => !folder || path.startsWith(`${folder}/`);

/** Every folder that holds a file, shortest first. */
export function foldersOf(paths: string[]) {
  const all = new Set<string>();
  for (const path of paths) {
    for (let at = path.indexOf("/"); at !== -1; at = path.indexOf("/", at + 1)) all.add(path.slice(0, at));
  }
  return [...all].sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
}

export const readFolder = (root: string) => cleanFolder(localStorage.getItem(KEY + root) ?? "");

/** The saved folder of the project; setting it also updates the other popup. */
export function useSearchFolder(root: string): [string, (folder: string) => void] {
  const [folder, setFolder] = useState(() => readFolder(root));
  useEffect(() => {
    setFolder(readFolder(root));
    const sync = () => setFolder(readFolder(root));
    window.addEventListener(CHANGED, sync);
    return () => window.removeEventListener(CHANGED, sync);
  }, [root]);
  const save = (next: string) => {
    const clean = cleanFolder(next);
    if (clean) localStorage.setItem(KEY + root, clean);
    else localStorage.removeItem(KEY + root);
    window.dispatchEvent(new Event(CHANGED));
  };
  return [folder, save];
}
