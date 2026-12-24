/** The bottom of the Project card: workflow status at the left, problem counts at the right. */
import type { DockviewApi } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { useProject } from "./project";
import { formatSize } from "./archive/tree";
import { isZip, zipState } from "./archive/zip";
import { useOn } from "./plugins/store";
import { ProblemsBadge } from "./problems/Badge";
import { ContextMenu, type MenuAt } from "./git/popups";
import { moreIcon, rerunIcon, stopIcon } from "./icons";
import {
  canRerun,
  canStop,
  clearRun,
  copyCommand,
  failedJobs,
  hasCard,
  labelOf,
  LABEL,
  latestRuns,
  overall,
  rerunWorkflow,
  stopWorkflow,
  type Status,
  useWorkflowRuns,
  type WorkflowRun,
} from "./workflows";
import { SlotOf } from "./plugins/host/kit";

function Mark({ status }: { status: Status }) {
  return status === "running" ? (
    <span className="spinner" />
  ) : (
    <span className="status-mark" data-status={status}>{status === "fail" ? "✗" : "✓"}</span>
  );
}

function WorkflowStatus({ root, dock }: { root: string; dock: DockviewApi }) {
  // The list and the overall mark follow each workflow's latest run; older ones are in the workflow's own history.
  const runs = latestRuns(useWorkflowRuns(root));
  const { openFile } = useProject();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const state = overall(runs);
  const [menu, setMenu] = useState<MenuAt>();

  const show = (run: WorkflowRun) => {
    // Without a card, the workflow file opens with its history beside it.
    if (hasCard(root, run)) dock.getPanel(run.card)?.api.setActive();
    else if (run.path) openFile(`${root}/${run.path}`);
    setOpen(false);
  };
  const menuFor = (run: WorkflowRun, x: number, y: number) => {
    const failed = failedJobs(root, run.card);
    setMenu({
      x,
      y,
      items: [
        { label: hasCard(root, run) ? "Show Terminal" : "Show History", run: () => show(run) },
        "separator",
        { label: "Rerun", disabled: !canRerun(root, run), run: () => void rerunWorkflow(root, run.card) },
        {
          label: "Rerun Failed Jobs",
          disabled: !canRerun(root, run) || run.status !== "fail" || !failed.length,
          run: () => void rerunWorkflow(root, run.card, failed),
        },
        { label: "Stop", disabled: !canStop(run), run: () => void stopWorkflow(root, run.card) },
        "separator",
        { label: "Copy Command", run: () => void copyCommand(root, run.card).catch(() => {}) },
        { label: "Clear Result", disabled: run.status === "running", run: () => clearRun(root, run.card) },
      ],
    });
  };

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) =>
      !box.current?.contains(e.target as Node) && !(e.target as Element).closest?.(".menu") && setOpen(false);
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

  if (!state) return <div className="status-item" data-empty>No workflow runs</div>;
  const failed = runs.filter((r) => r.status === "fail").length;
  const text = state === "fail" && runs.length > 1 ? `${failed} of ${runs.length} failed` : `${runs.length} workflow${runs.length === 1 ? "" : "s"}`;
  return (
    <div className="status-pop" ref={box}>
      <button className="status-item" data-status={state} title={`Workflows: ${LABEL[state]}`} onClick={() => setOpen(!open)}>
        <Mark status={state} />
        {text}
      </button>
      {open && (
        <div className="status-list" role="menu">
          {runs.map((run) => (
            <div
              key={run.card}
              className="status-row"
              role="menuitem"
              onContextMenu={(e) => {
                e.preventDefault();
                menuFor(run, e.clientX, e.clientY);
              }}
            >
              <button className="status-show" title="Show this run" onClick={() => show(run)}>
                <Mark status={run.status} />
                <span className="status-name">{run.name}</span>
                <span className="status-state">{labelOf(run)}</span>
              </button>
              {run.status === "running"
                ? (
                  <button className="status-act" title="Stop" disabled={!canStop(run)} onClick={() => void stopWorkflow(root, run.card)}>
                    {stopIcon}
                  </button>
                )
                : (
                  <button className="status-act" title="Rerun" disabled={!canRerun(root, run)} onClick={() => void rerunWorkflow(root, run.card)}>
                    {rerunIcon}
                  </button>
                )}
              <button
                className="status-act"
                title="More"
                onClick={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  menuFor(run, box.left, box.bottom);
                }}
              >
                {moreIcon}
              </button>
            </div>
          ))}
        </div>
      )}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}

/** In a zip: how much is in it. */
function ZipStatus({ root }: { root: string }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const load = () => void zipState(root).then(({ files, size }) => setText(`${files} ${files === 1 ? "file" : "files"}, ${formatSize(size)} unpacked`), () => {});
    load();
    window.addEventListener("brisa:fs", load);
    return () => window.removeEventListener("brisa:fs", load);
  }, [root]);
  return <div className="status-item">{text}</div>;
}

export function StatusBar({ root, dock, onProblems }: { root: string; dock: DockviewApi; onProblems: () => void }) {
  const problems = useOn("problems"), workflows = useOn("workflows");
  if (isZip(root)) return <div className="status-bar"><ZipStatus root={root} /></div>;
  return (
    <div className="status-bar">
      {workflows && <WorkflowStatus root={root} dock={dock} />}
      <SlotOf root={root} name="project.status" />
      {problems && <ProblemsBadge root={root} onOpen={onProblems} />}
    </div>
  );
}
