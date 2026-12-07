/** A card's tab. A preview tab reads in italics until double-clicked, edited or clicked into. */
import { DockviewDefaultTab, type IDockviewPanelHeaderProps } from "dockview-react";
import { pin, useProject } from "./project";

export function PanelTab(props: IDockviewPanelHeaderProps<{ preview?: boolean; pinned?: boolean }>) {
  const { persist } = useProject();
  const preview = props.params.preview;
  return (
    <DockviewDefaultTab
      {...props}
      data-pinned={props.params.pinned || undefined}
      style={preview ? { fontStyle: "italic" } : undefined}
      onDoubleClick={() => pin(props.containerApi.getPanel(props.api.id)) && persist()}
    />
  );
}
