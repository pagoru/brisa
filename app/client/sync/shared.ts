/**
 * The projects shared between computers (docs/sync/projects.md): read from and written to
 * projects.json, which settings sync carries. A project joins the list when it is opened and has
 * a GitHub origin. Which folder holds it on this computer is found from the folders' own origins.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { projectOrigins, projectsRead, projectsWrite } from "../backend";
import { useRecent } from "../recent";
import { cloneAddress, nameOf, readList, repoKey, writeList, type List } from "./projects";
import { getSync, syncNow } from "./store";

let list: List = {};
const listeners = new Set<() => void>();
const set = (next: List) => {
  list = next;
  listeners.forEach((listener) => listener());
};

export async function loadShared() {
  set(readList(await projectsRead()) ?? {});
}

/** Another sync run may have changed the file. */
window.addEventListener("brisa:projects-synced", () => void loadShared().catch(console.error));

async function save(next: List) {
  set(next);
  await projectsWrite(writeList(next));
  void syncNow();
}

/** Adds the project at `path` to the shared list when it has a GitHub origin. */
export async function track(path: string) {
  if (!getSync().enabled) return;
  const [origin] = await projectOrigins([path]);
  const key = origin && repoKey(origin);
  if (key?.startsWith("github.com/") && !list[key]) await save({ ...list, [key]: { name: nameOf(key) } });
}

/** Takes a project off the list on every computer. Its folder stays. */
export async function unshare(key: string) {
  const { [key]: _gone, ...rest } = list;
  await save(rest);
}

export type SharedProject = { key: string; name: string; address: string; path?: string };

const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener));

/** The shared list, with the folder each project has on this computer, if any. */
export function useShared(): SharedProject[] {
  const entries = useSyncExternalStore(subscribe, () => list);
  const recent = useRecent();
  const paths = recent.filter((r) => !r.missing).map((r) => r.path);
  const [found, setFound] = useState<Record<string, string>>({});
  const signature = paths.join("\n");
  useEffect(() => {
    projectOrigins(paths).then((origins) => {
      const next: Record<string, string> = {};
      origins.forEach((origin, i) => {
        const key = origin && repoKey(origin);
        if (key && !(key in next)) next[key] = paths[i];
      });
      setFound(next);
    }, () => {});
  }, [signature]);
  return Object.entries(entries)
    .map(([key, { name }]) => ({ key, name, address: cloneAddress(key), path: found[key] }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
