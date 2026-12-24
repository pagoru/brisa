/**
 * A card's tab. A preview tab reads in italics until double-clicked, edited or clicked into.
 * A tab of a file with problems has its name underlined with a red or yellow squiggle.
 * A terminal's tab has a spinner while it is running something, and a mark for how a workflow went.
 */
import { DockviewDefaultTab, type IDockviewPanelHeaderProps } from "dockview-react";
import { useTerminalJob } from "./jobs";
import { useOn } from "./plugins/store";
import { useTabBadge } from "./plugins/host/window";
import { useProblems } from "./problems/store";
import { isLive, useRuns } from "./runs";
import { closeCards, pin, useProject } from "./project";
import { useWorkflowStatus } from "./workflows";

const RESULTS = { pass: "Workflow passed", fail: "Workflow failed", skipped: "Workflow passed, with jobs skipped" };

export function PanelTab(props: IDockviewPanelHeaderProps<{ preview?: boolean }>) {
  const { root, persist } = useProject();
  const job = useTerminalJob(root, props.api.id);
  const status = useWorkflowStatus(root, props.api.id);
  const task = useRuns(root).find((r) => r.id === props.api.id);
  const running = !!job || status === "running" || isLive(task);
  const result = running ? undefined : task?.state === "failed" ? "fail" as const : status;
  const preview = props.params.preview;
  const badge = useTabBadge(root, props.api.component, props.params);
  const withProblems = useOn("problems");
  const list = useProblems(root).files.get(props.api.id);
  const problem = list?.length && withProblems ? (list.some((p) => p.error) ? "error" : "warning") : undefined;
  return (
    <DockviewDefaultTab
      {...props}
      data-running={running || undefined}
      data-workflow={result}
      data-problem={problem}
      data-badge={badge}
      title={task ? (isLive(task) ? `${task.task.name} is running. Closing this tab does not stop it.` : undefined) : job ? `Running: ${job}` : result && RESULTS[result]}
      closeActionOverride={() => closeCards(props.containerApi, [props.containerApi.getPanel(props.api.id)!])}
      style={preview ? { fontStyle: "italic" } : undefined}
      onDoubleClick={() => pin(props.containerApi.getPanel(props.api.id)) && persist()}
    />
  );
}
