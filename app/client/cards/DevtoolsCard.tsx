import { useEffect, useState } from "react";
import type { IDockviewPanelProps } from "dockview-react";

/** Chrome's own developer tools, served by the preview browser, in a frame. See docs/preview-chrome.md. */
export function DevtoolsCard({ api, params }: IDockviewPanelProps<{ url: string }>) {
  const [url, setUrl] = useState(params.url);
  // A new preview page has a new address: the frame follows it.
  useEffect(() => {
    const listener = api.onDidParametersChange((next) => next.url && setUrl(next.url));
    return () => listener.dispose();
  }, [api]);
  return <iframe className="devtools" title="Developer tools" src={url} style={{ width: "100%", height: "100%", border: 0 }} />;
}
