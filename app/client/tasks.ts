/** The commands a project offers: `package.json` scripts and `deno.json` tasks. */
import { useEffect, useRef, useState } from "react";
import { findManifests } from "./backend";
import { inFolder, useSearchFolder } from "./find/folder";
import { findTasks, type Group } from "./findTasks";
import { providedTasks } from "./plugins/host/brisa/run";
import { onRegistry, taskSources } from "./plugins/host/registry";

export type { Group, Task } from "./findTasks";

/** The tasks that plugins find, by the file they are in. */
async function groupsOfPlugins(root: string): Promise<Group[]> {
  if (!taskSources.any()) return [];
  return (await providedTasks(root)).map(({ path, tasks }) => ({
    dir: path.slice(0, path.lastIndexOf("/")),
    tasks: tasks.map((it) => ({ name: it.name, detail: it.about ?? it.command, command: it.command, cwd: it.cwd ? `${root}/${it.cwd}` : root, source: { path, line: 1, column: 0 } })),
  }));
}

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
    let turn = 0;
    const load = async () => {
      const now = ++turn;
      const own = await findManifests(root).then((found) => findTasks(root, found ?? []), () => []);
      const added = await groupsOfPlugins(root).catch(() => []);
      if (now === turn) show([...own, ...added]);
    };
    void load();
    const off = onRegistry(() => taskSources.any() !== had && ((had = taskSources.any()), void load()));
    let had = taskSources.any();
    window.addEventListener("brisa:fs", load);
    return () => {
      off();
      turn = -1;
      window.removeEventListener("brisa:fs", load);
    };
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
