/** Toasts at the bottom right for what runs in the background, on the welcome screen only (projects use RailTasks). */
import { useEffect, useRef, useState } from "react";
import { dismissFailed, dismissTask, type Task, useTasks, visible } from "./background";
import { rerunIcon, stopIcon } from "./icons";
import { useSettings } from "./settings/store";

const MAX = 3;

function Mark({ task }: { task: Task }) {
  return task.status === "running"
    ? <span className="spinner" />
    : <span className="status-mark" data-status={task.status === "failed" ? "fail" : "pass"}>{task.status === "failed" ? "✗" : "✓"}</span>;
}

export function Row({ task, list }: { task: Task; list?: boolean }) {
  const { progress } = task;
  const text = task.status === "failed" ? task.error : task.detail;
  return (
    <div className="task" data-status={task.status}>
      <Mark task={task} />
      <div className="task-text">
        <span className="task-label">{task.label}</span>
        {text && <span className="task-detail" title={text}>{text}</span>}
        {progress && progress.total > 0 && task.status === "running" && (
          <span className="task-bar" role="progressbar" aria-valuenow={progress.done} aria-valuemax={progress.total}>
            <span style={{ width: `${Math.min(100, (progress.done / progress.total) * 100)}%` }} />
          </span>
        )}
      </div>
      {progress && progress.total > 0 && task.status === "running" && <span className="task-count">{progress.done} of {progress.total}</span>}
      {task.status === "running" && task.cancel && (
        <button className="status-act" title="Cancel" onClick={task.cancel}>{stopIcon}</button>
      )}
      {task.status === "failed" && task.retry && (
        <button className="status-act" title="Retry" onClick={() => (dismissTask(task.id), task.retry!())}>{rerunIcon}</button>
      )}
      {task.status === "failed" && (
        <button className="status-act" title="Dismiss" onClick={() => dismissTask(task.id)}>×</button>
      )}
      {list && task.status !== "running" && task.status !== "failed" && <span className="task-count">Done</span>}
    </div>
  );
}

export function BackgroundTasks() {
  const on = useSettings().values["appearance.backgroundTasks"];
  const tasks = useTasks();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const now = Date.now();
  const shown = tasks.filter((t) => visible(t, now));

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (!on || (!shown.length && !open)) return null;

  if (open) {
    const all = [...tasks].reverse();
    return (
      <div className="tasks" ref={box}>
        <div className="tasks-list" role="dialog" aria-label="Background tasks">
          <div className="tasks-head">
            <span>Background tasks</span>
            {tasks.some((t) => t.status === "failed") && <button className="tasks-link" onClick={dismissFailed}>Clear failed</button>}
            <button className="status-act" title="Close" onClick={() => setOpen(false)}>×</button>
          </div>
          {all.length ? all.map((t) => <Row key={t.id} task={t} list />) : <div className="task-empty">Nothing is running.</div>}
        </div>
      </div>
    );
  }

  // Failures first, so they are never hidden behind "more".
  const order = [...shown].sort((a, b) => Number(b.status === "failed") - Number(a.status === "failed"));
  const rest = Math.max(order.length - MAX, 0);
  return (
    <div className="tasks" ref={box}>
      {order.slice(0, MAX).map((t) => (
        <div key={t.id} className="toast" onClick={(e) => !(e.target as Element).closest("button") && setOpen(true)} title="Show all background tasks">
          <Row task={t} />
        </div>
      ))}
      {rest > 0 && <button className="toast toast-more" onClick={() => setOpen(true)}>+{rest} more</button>}
    </div>
  );
}
