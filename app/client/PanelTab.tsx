/**
 * A card's tab. A preview tab reads in italics until double-clicked, edited or clicked into.
 * A terminal's tab has a spinner while it is running something, and a mark for how a workflow went.
 */
import { DockviewDefaultTab, type IDockviewPanelHeaderProps } from "dockview-react";
import { useTerminalJob } from "./jobs";
import { pin, useProject } from "./project";
import { useWorkflowStatus } from "./workflows";

const RESULTS = { pass: "Workflow passed", fail: "Workflow failed", skipped: "Workflow passed, with jobs skipped" };

export function PanelTab(props: IDockviewPanelHeaderProps<{ preview?: boolean }>) {
  const { root, persist } = useProject();
  const job = useTerminalJob(root, props.api.id);
  const status = useWorkflowStatus(root, props.api.id);
  const running = !!job || status === "running";
  const result = !running && status !== "running" ? status : undefined;
  const preview = props.params.preview;
  return (
    <DockviewDefaultTab
      {...props}
      data-running={running || undefined}
      data-workflow={result}
      title={job ? `Running: ${job}` : result && RESULTS[result]}
      style={preview ? { fontStyle: "italic" } : undefined}
      onDoubleClick={() => pin(props.containerApi.getPanel(props.api.id)) && persist()}
    />
  );
}
