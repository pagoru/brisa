import "../find/find.css";
import { FolderFilter } from "../find/FolderFilter";
import { baseName, useProject } from "../project";
import { isLive, rerun, runOf, stopRun, type TaskRun, useRuns } from "../runs";
import { TaskAct } from "./TaskAct";
import { type Task, useFolderTasks, useTasks } from "../tasks";

/** A click runs the task, or shows its console while it runs. The name of an idle one opens where it is written. */
function TaskRow({ task, run }: { task: Task; run?: TaskRun }) {
  const { runTask, showRun, openFile } = useProject();
  const { name, command, detail, source } = task;
  const live = isLive(run);
  const open = () => (live ? showRun(run!.id) : runTask(task));
  return (
    <div className="row task" data-live={live || undefined} title={live ? `${command}: show its console` : command} onClick={open}>
      {live
        ? <TaskAct kind="stop" stopping={run!.state === "stopping"} name={name} onClick={() => stopRun(run!.id)} />
        : <TaskAct kind="run" name={name} onClick={open} />}
      <span
        className="task-name"
        title={live ? "Show its console" : `Show in ${baseName(source.path)}`}
        onClick={(e) => {
          if (live) return;
          e.stopPropagation();
          openFile(source.path, source);
        }}
      >
        {name}
      </span>
      {live && <span className="spinner" />}
      <span className="hint">{detail}</span>
      {live && <span className="task-again"><TaskAct kind="rerun" name={name} onClick={() => rerun(run!.id)} /></span>}
    </div>
  );
}

export function TasksCard() {
  const { root, openFile } = useProject();
  const runs = useRuns(root);
  const all = useTasks(root);
  const { folder, setFolder, files, groups } = useFolderTasks(root, all ?? []);

  if (all?.length === 0) return <div className="center">No package.json or composer.json scripts, deno.json tasks or Cargo packages</div>;

  return (
    <div className="tree tasks-tree">
      <FolderFilter folder={folder} files={files} onChange={setFolder} />
      {all && groups.length === 0 && <div className="center">No tasks in {folder}</div>}
      {groups.map(({ dir, tasks }) => (
        <section key={dir}>
          <div className="row hint" title="Open the file" onClick={() => openFile(tasks[0].source.path)}>
            {dir === root ? baseName(root) : dir.slice(root.length + 1)}
          </div>
          {tasks.map((task) => <TaskRow key={task.name} task={task} run={runOf(runs, root, task)} />)}
        </section>
      ))}
    </div>
  );
}
