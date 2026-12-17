import "../find/find.css";
import { useMemo } from "react";
import { FolderFilter } from "../find/FolderFilter";
import { inFolder, useSearchFolder } from "../find/folder";
import { baseName, useProject } from "../project";
import { useTasks } from "../tasks";

export function TasksCard() {
  const { root, runTask, openFile } = useProject();
  const all = useTasks(root);
  const [folder, setFolder] = useSearchFolder(root);
  const rel = (path: string) => path.slice(root.length + 1);
  const files = useMemo(() => (all ?? []).map((g) => rel(g.tasks[0].source.path)), [all, root]);
  const groups = all?.filter((g) => inFolder(rel(g.tasks[0].source.path), folder));

  if (all?.length === 0) return <div className="center">No package.json scripts or deno.json tasks</div>;

  return (
    <div className="tree tasks-tree">
      <FolderFilter folder={folder} files={files} onChange={setFolder} />
      {groups?.length === 0 && <div className="center">No tasks in {folder}</div>}
      {groups?.map(({ dir, tasks }) => (
        <section key={dir}>
          <div className="row hint" title="Open the file" onClick={() => openFile(tasks[0].source.path)}>
            {dir === root ? baseName(root) : dir.slice(root.length + 1)}
          </div>
          {tasks.map((task) => (
            <div key={task.name} className="row task" title={task.command} onClick={() => runTask(task)}>
              <span className="play">▶</span>
              <span
                className="task-name"
                title={`Show in ${baseName(task.source.path)}`}
                onClick={(e) => {
                  e.stopPropagation();
                  openFile(task.source.path, task.source);
                }}
              >
                {task.name}
              </span>
              <span className="hint">{task.detail}</span>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
