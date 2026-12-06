import { useEffect, useState } from "react";
import { findManifests } from "../backend";
import { baseName, useProject } from "../project";
import { findTasks, type Group } from "../tasks";

export function TasksCard() {
  const { root, runTask } = useProject();
  const [groups, setGroups] = useState<Group[]>();

  useEffect(() => {
    const load = () => findManifests(root).then((found) => setGroups(findTasks(root, found ?? [])), () => setGroups([]));
    load();
    window.addEventListener("brisa:fs", load);
    return () => window.removeEventListener("brisa:fs", load);
  }, [root]);

  if (groups?.length === 0) return <div className="center">No package.json scripts or deno.json tasks</div>;

  return (
    <div className="tree">
      {groups?.map(({ dir, tasks }) => (
        <section key={dir}>
          <div className="row hint">{dir === root ? baseName(root) : dir.slice(root.length + 1)}</div>
          {tasks.map((task) => (
            <div key={task.name} className="row task" title={task.command} onClick={() => runTask(task)}>
              <span className="play">▶</span>
              <span>{task.name}</span>
              <span className="hint">{task.detail}</span>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
