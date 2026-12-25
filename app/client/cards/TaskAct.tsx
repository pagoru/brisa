/** The run, stop and rerun buttons of a task, and its row in the Background Tasks list. */
import { useEffect, useState } from "react";
import { baseName, useProject } from "../project";
import type { RunState } from "../runState";
import { isLive, rerun, stopRun, type TaskRun } from "../runs";
import { rerunIcon } from "../icons";
import { duration } from "./RunView";

const play = <svg viewBox="0 0 16 16" aria-hidden><path d="M5 3.6v8.8a.5.5 0 0 0 .77.42l6.6-4.4a.5.5 0 0 0 0-.84l-6.6-4.4A.5.5 0 0 0 5 3.6z" fill="currentColor" /></svg>;
const square = <svg viewBox="0 0 16 16" aria-hidden><rect x="4" y="4" width="8" height="8" rx="1.2" fill="currentColor" /></svg>;
const icons = { run: play, stop: square, rerun: rerunIcon };

type Props = { kind: "run" | "stop" | "rerun"; name: string; stopping?: boolean; onClick: () => void };

export function TaskAct({ kind, name, stopping, onClick }: Props) {
  const tip = kind === "run" ? `Run ${name}` : kind === "rerun" ? `Stop ${name} and run it again` : stopping ? `${name} is stopping. Click to end it now` : `Stop ${name}`;
  return (
    <button className="task-act" data-kind={kind} data-stopping={stopping || undefined} title={tip} aria-label={tip} onClick={(e) => (e.stopPropagation(), onClick())}>
      {icons[kind]}
    </button>
  );
}

export const WORDS: Record<RunState, string> = { running: "Running", stopping: "Stopping", done: "Finished", failed: "Failed", stopped: "Stopped" };

/** How long it runs, or ran. */
export function useTime(run?: TaskRun) {
  const live = isLive(run);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [live]);
  return run ? duration(Math.max(1000, (run.ended ?? Date.now()) - run.started)) : "";
}

export function RunRow({ run, onShow }: { run: TaskRun; onShow: () => void }) {
  const { root } = useProject();
  const time = useTime(run);
  const live = isLive(run);
  const { name, cwd, command } = run.task;
  const folder = cwd === root ? baseName(root) : cwd.startsWith(`${root}/`) ? cwd.slice(root.length + 1) : baseName(cwd);
  const state = run.state === "running" ? time : run.state === "failed" ? `Failed with code ${run.code}` : WORDS[run.state];
  return (
    <div className="task run-row" role="button" tabIndex={0} title={`Show the console of ${name}`} onClick={onShow} onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onShow()}>
      {live
        ? <span className="spinner" />
        : <span className="status-mark" data-status={run.state === "failed" ? "fail" : run.state === "done" ? "pass" : undefined}>{run.state === "failed" ? "✗" : run.state === "done" ? "✓" : "■"}</span>}
      <div className="task-text">
        <span className="task-label">{name}</span>
        <span className="task-detail">{folder} · {command}</span>
      </div>
      <span className="task-count">{state}</span>
      <TaskAct kind={live ? "rerun" : "run"} name={name} onClick={() => rerun(run.id)} />
      {live && <TaskAct kind="stop" stopping={run.state === "stopping"} name={name} onClick={() => stopRun(run.id)} />}
    </div>
  );
}
