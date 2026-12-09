/** The icon of a workflow file in the tree: how its latest run in this app went. */
import { LABEL, type WorkflowRun } from "./workflows";

const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

/** `run` is null when the workflow has not run here. */
export function WorkflowMark({ run }: { run: WorkflowRun | null }) {
  const when = run && new Date(run.ended ?? run.at).toLocaleString();
  const title = run ? `${LABEL[run.status]}${run.status === "running" ? ", started" : ""} ${when}` : "Not run yet";
  if (run?.status === "running") return <span className="icon wf-mark" title={title}><span className="spinner" /></span>;
  const color = !run ? "gray" : run.status === "fail" ? "red" : run.status === "skipped" ? "yellow" : "green";
  return (
    <svg className="icon wf-mark" viewBox="0 0 16 16" style={{ color: color === "gray" ? "var(--icon-gray)" : `var(--ansi-${color})` }}>
      <title>{title}</title>
      {!run
        ? <circle cx="8" cy="8" r="5.5" {...line} strokeWidth={1.3} />
        : run.status === "fail"
        ? <path {...line} d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
        : <path {...line} d="M3 8.5l3.2 3L13 4.5" />}
    </svg>
  );
}
