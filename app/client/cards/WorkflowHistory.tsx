/** The runs of a workflow file, beside its editor: every run kept here, and the logs of the one picked. */
import type { DockviewApi } from "dockview-react";
import { useEffect, useState } from "react";
import { rerunIcon, stopIcon } from "../icons";
import { baseName } from "../project";
import { WorkflowMark } from "../WorkflowMark";
import {
  canRerun,
  canStop,
  clearRun,
  hasCard,
  labelOf,
  rerunWorkflow,
  runWorkflow,
  stopWorkflow,
  useRunData,
  useWorkflowRuns,
  type WorkflowRun,
} from "../workflows";
import { duration, RunSteps } from "./RunView";

/** Counts up while it runs. */
function useNow(running: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

function Row({ root, run, selected, onPick, onRun }: {
  root: string;
  run: WorkflowRun;
  selected: boolean;
  onPick: () => void;
  onRun: () => void;
}) {
  const running = run.status === "running";
  const now = useNow(running);
  const data = useRunData(root, run.card);
  const jobs = data?.jobs.length ?? 0;
  const failed = data?.jobs.filter((j) => j.state === "failure").length ?? 0;
  const summary = jobs ? `${jobs} job${jobs === 1 ? "" : "s"}${failed ? `, ${failed} failed` : ""}` : "";
  return (
    <div className="wf-row" aria-selected={selected} onClick={onPick}>
      <WorkflowMark run={run} />
      <span className="wf-when" title={new Date(run.at).toLocaleString()}>{new Date(run.at).toLocaleString()}</span>
      <span className="wf-sum">{[labelOf(run), summary].filter(Boolean).join(" · ")}</span>
      <span className="run-time">{duration((run.ended ?? now) - run.at)}</span>
      {running
        ? (
          <button className="wf-act" title="Stop" disabled={!canStop(run)} onClick={(e) => (e.stopPropagation(), void stopWorkflow(root, run.card))}>
            {stopIcon}
          </button>
        )
        : (
          <button className="wf-act" title={canRerun(root, run) ? "Rerun in its card" : "Run again"} onClick={(e) => (e.stopPropagation(), onRun())}>
            {rerunIcon}
          </button>
        )}
      <button className="wf-act" title="Remove from history" disabled={running} onClick={(e) => (e.stopPropagation(), clearRun(root, run.card))}>
        ✕
      </button>
    </div>
  );
}

function Detail({ root, run, dock }: { root: string; run: WorkflowRun; dock: DockviewApi }) {
  const data = useRunData(root, run.card);
  const open = hasCard(root, run);
  return (
    <div className="wf-detail">
      <div className="wf-detail-bar">
        <span>{labelOf(run)}</span>
        {open && <button onClick={() => dock.getPanel(run.card)?.api.setActive()}>Show Terminal</button>}
      </div>
      {data?.jobs.some((j) => j.key)
        ? <RunSteps key={run.card} run={data} />
        : <div className="wf-empty">{open ? "Waiting for the first job. See the terminal." : "No steps were recorded for this run."}</div>}
    </div>
  );
}

export function WorkflowHistory({ root, path, dock }: { root: string; path: string; dock: DockviewApi }) {
  const name = baseName(path);
  const all = useWorkflowRuns(root);
  const runs = all.filter((r) => r.name === name).reverse();
  const [picked, setPicked] = useState<string>();
  const selected = runs.find((r) => r.card === picked) ?? runs[0];
  const latest = runs[0];
  // A new run is the one to watch.
  useEffect(() => setPicked(undefined), [latest?.card, latest?.at]);
  const again = (run: WorkflowRun) => (canRerun(root, run) ? void rerunWorkflow(root, run.card) : void runWorkflow(dock, root, path));
  return (
    <div className="wf-history">
      <div className="wf-head">
        <span>Runs</span>
        <button disabled={latest?.status === "running"} onClick={() => (latest ? again(latest) : void runWorkflow(dock, root, path))}>
          {latest ? "Run again" : "Run"}
        </button>
      </div>
      {runs.length === 0 ? <div className="wf-empty">No runs yet.</div> : (
        <>
          <div className="wf-list">
            {runs.map((run) => (
              <Row key={run.card} root={root} run={run} selected={run === selected} onPick={() => setPicked(run.card)} onRun={() => again(run)} />
            ))}
          </div>
          {selected && <Detail root={root} run={selected} dock={dock} />}
        </>
      )}
    </div>
  );
}
