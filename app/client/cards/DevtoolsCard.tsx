import type { IDockviewPanelProps } from "dockview-react";

/** Chrome's own developer tools, served by the preview browser, in a frame. See docs/preview-chrome.md. */
export function DevtoolsCard({ params }: IDockviewPanelProps<{ url: string }>) {
  return <iframe className="devtools" title="Developer tools" src={params.url} style={{ width: "100%", height: "100%", border: 0 }} />;
}
