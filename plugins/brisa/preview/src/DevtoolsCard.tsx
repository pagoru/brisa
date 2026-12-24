import { useEffect, useState } from "react";
import type { IDockviewPanelProps } from "dockview-react";

/** Chrome's own developer tools, served by the preview browser, in a frame. See docs/preview-chrome.md. */
/** Devtools resets the page's emulated theme when it connects, so the screens are told to set it again. */
export const DEVTOOLS_CONNECTED = "brisa:devtools-connected";
const connected = () => {
  for (const wait of [0, 300, 1000, 2500]) setTimeout(() => window.dispatchEvent(new Event(DEVTOOLS_CONNECTED)), wait);
};

export function DevtoolsCard({ api, params }: IDockviewPanelProps<{ url: string }>) {
  const [url, setUrl] = useState(params.url);
  // A new preview page has a new address: the frame follows it.
  useEffect(() => {
    const listener = api.onDidParametersChange((next) => next.url && setUrl(next.url));
    return () => listener.dispose();
  }, [api]);
  return <DevtoolsFrame url={url} />;
}

export const DevtoolsFrame = ({ url }: { url: string }) => (
  <iframe className="devtools" title="Developer tools" src={url} onLoad={connected} style={{ width: "100%", height: "100%", border: 0 }} />
);
