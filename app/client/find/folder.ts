/** The folder both searches are limited to, remembered per project until cleared. */
import { useEffect, useState } from "react";
import { renamed } from "../rename";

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

/** The folder keeps its place as the filter after it, or a folder around it, was renamed or moved. */
export function renameFolder(from: string, to: string) {
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(KEY)) continue;
    const root = key.slice(KEY.length);
    const path = `${root}/${localStorage.getItem(key)}`;
    const next = renamed(path, from, to);
    if (next !== path && next.startsWith(`${root}/`)) localStorage.setItem(key, next.slice(root.length + 1));
  }
  window.dispatchEvent(new Event(CHANGED));
}

const ONLY = "brisa.searchFolderOnly:";

/** Whether the Project card shows just the filtered folder. Kept per project; it has no effect without a filter. */
export function useOnlyFolder(root: string): [boolean, (only: boolean) => void] {
  const read = () => !!readFolder(root) && localStorage.getItem(ONLY + root) === "1";
  const [only, setOnly] = useState(read);
  useEffect(() => {
    const sync = () => setOnly(read());
    sync();
    window.addEventListener(CHANGED, sync);
    return () => window.removeEventListener(CHANGED, sync);
  }, [root]);
  const save = (next: boolean) => {
    if (next) localStorage.setItem(ONLY + root, "1");
    else localStorage.removeItem(ONLY + root);
    window.dispatchEvent(new Event(CHANGED));
  };
  return [only, save];
}

export function saveFolder(root: string, folder: string) {
  const clean = cleanFolder(folder);
  if (clean) localStorage.setItem(KEY + root, clean);
  else {
    localStorage.removeItem(KEY + root);
    localStorage.removeItem(ONLY + root);
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** The saved folder of the project; setting it also updates the other popup. */
export function useSearchFolder(root: string): [string, (folder: string) => void] {
  const [folder, setFolder] = useState(() => readFolder(root));
  useEffect(() => {
    setFolder(readFolder(root));
    const sync = () => setFolder(readFolder(root));
    window.addEventListener(CHANGED, sync);
    return () => window.removeEventListener(CHANGED, sync);
  }, [root]);
  return [folder, (next) => saveFolder(root, next)];
}
