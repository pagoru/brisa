/** The commands a project offers: `package.json` scripts and `deno.json` tasks. */
import { useEffect, useState } from "react";
import { findManifests } from "./backend";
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
