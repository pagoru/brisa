/**
 * The Background Tasks button of the rail, and the list it opens on click: the project's
 * tasks (runs.ts), whose rows open their console, and Brisa's own jobs.
 * A ring around the button says what happens: an accent sweep while something runs, a short
 * closing ring when all is done, a red ring for a failure until the list is opened. See docs/background-tasks.md.
 */
import { useEffect, useRef, useState } from "react";
import { DELAY_MS, dismissFinished, railState, type Task, useTasks } from "./background";
import { Row } from "./BackgroundTasks";
import { icons } from "./icons";
import type { DockviewApi } from "dockview-react";
import { RunRow } from "./cards/TaskAct";
import { useProject } from "./project";
import { clearRuns, isLive, seeRuns, showRun, type TaskRun, useRuns } from "./runs";
import { useSettings } from "./settings/store";

/** How long the closing ring shows after the last task ends. Matches `rail-ring-fade` in app.css. */
const DONE_MS = 1200;

type Ring = "idle" | "running" | "done" | "failed";

/** The ring, drawn as one stroke so it is as thick on every side and follows the button's corners. */
function RingMark({ ring, failed }: { ring: Ring; failed: boolean }) {
  if (ring === "idle") return null;
  return (
    <svg className="rail-ring" data-ring={ring} data-failed={failed || undefined} viewBox="0 0 28 28" aria-hidden>
      <rect className="track" x=".75" y=".75" width="26.5" height="26.5" rx="7.25" />
      <rect className="arc" x=".75" y=".75" width="26.5" height="26.5" rx="7.25" pathLength="100" />
    </svg>
  );
}

export function RailTasks({ dock }: { dock?: DockviewApi }) {
  const { root } = useProject();
  const runs = useRuns(root);
  const liveRuns = runs.filter(isLive);
  const endedRuns = runs.filter((r) => !isLive(r) && !r.cleared).sort((a, b) => b.ended! - a.ended!);
  const on = useSettings().values["appearance.backgroundTasks"];
  const tasks = useTasks();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<ReadonlySet<number>>(new Set());
  const [done, setDone] = useState(false);
  const [, tick] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  /** The list hangs down from a button in the upper half of the window, and grows up from one in the lower half. */
  const [down, setDown] = useState(false);
  const now = Date.now();
  const { running, failed: jobFailed } = railState(tasks, seen, now);
  // A failure whose console is in front was already seen.
  const failed = jobFailed || runs.some((r) => r.state === "failed" && !r.seen && !dock?.getPanel(r.id)?.api.isVisible);
  const busy = running || liveRuns.length > 0;
  const wasRunning = useRef(false);

  // A task that just started shows only after the delay, so check again then.
  useEffect(() => {
    const waiting = tasks.filter((t) => t.status === "running" && now - t.started < DELAY_MS);
    if (!waiting.length) return;
    const wait = Math.min(...waiting.map((t) => t.started + DELAY_MS - now));
    const timer = setTimeout(() => tick((n) => n + 1), wait);
    return () => clearTimeout(timer);
  });

  // The ring closes once when the last running task ends.
  useEffect(() => {
    if (wasRunning.current && !busy) {
      setDone(true);
      const timer = setTimeout(() => setDone(false), DONE_MS);
      wasRunning.current = busy;
      return () => clearTimeout(timer);
    }
    if (busy) setDone(false);
    wasRunning.current = busy;
  }, [busy]);

  // Opening the list is seeing its failures.
  const failedIds = tasks.filter((t) => t.status === "failed").map((t) => t.id).join();
  useEffect(() => {
    if (open) setSeen((old) => new Set([...old, ...tasks.filter((t) => t.status === "failed").map((t) => t.id)]));
  }, [open, failedIds]);

  useEffect(() => {
    if (open) seeRuns(root);
  }, [open, runs]);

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

  if (!on) return null;

  const ring: Ring = busy ? "running" : failed ? "failed" : done ? "done" : "idle";
  const live = tasks.filter((t) => t.status === "running");
  // Newest first, failures before the rest.
  const finished = tasks.filter((t) => t.status !== "running").reverse().sort((a, b) => Number(b.status === "failed") - Number(a.status === "failed"));
  const tip = "Background Tasks" + (live.length + liveRuns.length ? ` (${live.length + liveRuns.length} running)` : failed ? " (a task failed)" : "");
  const row = (run: TaskRun) => <RunRow key={run.id} run={run} onShow={() => dock && (showRun(dock, run.id), setOpen(false))} />;
  const section = (list: Task[]) => list.map((t) => <Row key={t.id} task={t} list />);

  return (
    <div className="rail-tasks" ref={box}>
      <button
        className={open ? "open" : ""}
        data-tip={open ? undefined : tip}
        aria-label="Background Tasks"
        aria-expanded={open}
        data-rail="background"
        data-tauri-drag-region="false"
        onClick={(e) => {
          setDown(e.currentTarget.getBoundingClientRect().top < window.innerHeight / 2);
          setOpen((o) => !o);
        }}
      >
        {icons.inbox}
        <RingMark ring={ring} failed={failed} />
        {liveRuns.length > 0 && <span className="rail-count">{liveRuns.length}</span>}
      </button>
      {open && (
        <div className={`rail-tasks-list rail-side${down ? " down" : ""}`} data-tauri-drag-region="false" role="dialog" aria-label="Background tasks">
          <div className="rail-tasks-head">
            <span>Background tasks</span>
            {live.length + liveRuns.length > 0 && <span className="rail-tasks-count">{live.length + liveRuns.length} running</span>}
            <span className="fill" />
            {finished.length + endedRuns.length > 0 && <button className="tasks-link" onClick={() => (dismissFinished(), clearRuns(root, (id) => !!dock?.getPanel(id)))}>Clear</button>}
          </div>
          {liveRuns.map(row)}
          {section(live)}
          {live.length + liveRuns.length > 0 && finished.length + endedRuns.length > 0 && <div className="rail-tasks-sep" />}
          {finished.length + endedRuns.length > 0 && <div className="rail-tasks-section">Finished</div>}
          {endedRuns.map(row)}
          {section(finished)}
          {!tasks.length && !liveRuns.length && !endedRuns.length && <div className="task-empty">Nothing is running.</div>}
        </div>
      )}
    </div>
  );
}
