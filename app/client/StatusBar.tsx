/** Workflow status, at the bottom left of the Project card. */
import type { DockviewApi } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { overall, useWorkflowRuns, type Status } from "./workflows";

const LABEL: Record<Status, string> = {
  running: "Running",
  pass: "Passed",
  fail: "Failed",
  skipped: "Passed, jobs skipped",
};

function Mark({ status }: { status: Status }) {
  return status === "running" ? (
    <span className="spinner" />
  ) : (
    <span className="status-mark" data-status={status}>{status === "fail" ? "✗" : "✓"}</span>
  );
}

export function WorkflowStatus({ root, dock }: { root: string; dock: DockviewApi }) {
  const runs = useWorkflowRuns(root);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const state = overall(runs);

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

  useEffect(() => {
    if (!runs.length) setOpen(false);
  }, [runs.length]);

  if (!state) return <div className="status-bar"><div className="status-item" data-empty>No workflow runs</div></div>;
  const failed = runs.filter((r) => r.status === "fail").length;
  const text = state === "fail" && runs.length > 1 ? `${failed} of ${runs.length} failed` : `${runs.length} workflow${runs.length === 1 ? "" : "s"}`;
  return (
    <div className="status-bar"><div className="status-pop" ref={box}>
      <button className="status-item" data-status={state} title={`Workflows: ${LABEL[state]}`} onClick={() => setOpen(!open)}>
        <Mark status={state} />
        {text}
      </button>
      {open && (
        <div className="status-list" role="menu">
          {runs.map((run) => (
            <button
              key={run.card}
              role="menuitem"
              title="Show this run"
              onClick={() => {
                dock.getPanel(run.card)?.api.setActive();
                setOpen(false);
              }}
            >
              <Mark status={run.status} />
              <span className="status-name">{run.name}</span>
              <span className="status-state">{LABEL[run.status]}</span>
            </button>
          ))}
        </div>
      )}
    </div></div>
  );
}
