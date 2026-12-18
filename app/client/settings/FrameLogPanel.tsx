/** Settings > Debug: the Preview frame log (setting `debug.previewFrames`). */
import { useState } from "react";
import { frameLogClear, frameLogLines } from "../preview/frameLog";

export function FrameLogPanel() {
  const [lines, setLines] = useState<string[]>(frameLogLines());
  const refresh = () => setLines(frameLogLines());
  return (
    <div className="group">
      <div className="option">
        <div className="about">
          <div className="title">Preview frame log</div>
          <pre style={{ whiteSpace: "pre-wrap", userSelect: "text", fontSize: "calc(11px * var(--ui-scale))", margin: "6px 0 0", maxHeight: 320, overflow: "auto" }}>
            {lines.length ? lines.slice(-120).join("\n") : "Empty. Turn on Log Preview frames, click around in the Preview, then press Refresh."}
          </pre>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button className="action" onClick={refresh}>Refresh</button>
          <button className="action" onClick={() => void navigator.clipboard.writeText(frameLogLines().join("\n"))}>Copy all</button>
          <button className="action" onClick={() => { frameLogClear(); refresh(); }}>Clear</button>
        </div>
      </div>
    </div>
  );
}
