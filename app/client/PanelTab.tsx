/**
 * A card's tab. A preview tab reads in italics until double-clicked, edited or clicked into.
 * A terminal's tab has a spinner while it is running something.
 */
import { DockviewDefaultTab, type IDockviewPanelHeaderProps } from "dockview-react";
import { useTerminalJob } from "./jobs";
import { pin, useProject } from "./project";

export function PanelTab(props: IDockviewPanelHeaderProps<{ preview?: boolean }>) {
  const { root, persist } = useProject();
  const job = useTerminalJob(root, props.api.id);
  const preview = props.params.preview;
  return (
    <DockviewDefaultTab
      {...props}
      data-running={job ? true : undefined}
      title={job && `Running: ${job}`}
      style={preview ? { fontStyle: "italic" } : undefined}
      onDoubleClick={() => pin(props.containerApi.getPanel(props.api.id)) && persist()}
    />
  );
}
