/** The commands a project offers: `package.json` scripts and `deno.json` tasks. */
import { useEffect, useRef, useState } from "react";
import { findManifests } from "./backend";
import { findTasks, type Group } from "./findTasks";

export type { Group, Task } from "./findTasks";

/** The project's tasks, kept up to date. `undefined` while loading. */
export function useTasks(root: string) {
  const [groups, setGroups] = useState<Group[]>();
  const last = useRef("");

  useEffect(() => {
    // Most file changes leave the manifests as they were: skip the redraw.
    const show = (next: Group[]) => {
      const text = JSON.stringify(next);
      if (text === last.current) return;
      last.current = text;
      setGroups(next);
    };
    const load = () => findManifests(root).then((found) => show(findTasks(root, found ?? [])), () => show([]));
    load();
    window.addEventListener("brisa:fs", load);
    return () => window.removeEventListener("brisa:fs", load);
  }, [root]);

  return groups;
}
