/** The commands a project offers: `package.json` scripts and `deno.json` tasks. */
import { useEffect, useState } from "react";
import { findManifests } from "./backend";
import { inFolder, useSearchFolder } from "./find/folder";
import { findTasks, type Group } from "./findTasks";

export type { Group, Task } from "./findTasks";

/** The project's tasks, kept up to date. `undefined` while loading. */
export function useTasks(root: string) {
  const [groups, setGroups] = useState<Group[]>();

  useEffect(() => {
    const load = () => findManifests(root).then((found) => setGroups(findTasks(root, found ?? [])), () => setGroups([]));
    load();
    window.addEventListener("brisa:fs", load);
    return () => window.removeEventListener("brisa:fs", load);
  }, [root]);

  return groups;
}

/** The groups inside the folder the searches are limited to, and the files to pick that folder from. */
export function useFolderTasks(root: string, groups: Group[]) {
  const [folder, setFolder] = useSearchFolder(root);
  const rel = (g: Group) => g.tasks[0].source.path.slice(root.length + 1);
  const files = groups.map(rel);
  return { folder, setFolder, files, groups: groups.filter((g) => inFolder(rel(g), folder)) };
}
