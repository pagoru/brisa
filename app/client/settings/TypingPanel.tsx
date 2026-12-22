/** Settings > Debug: how fast the type service answered while typing. */
import { useSyncExternalStore } from "react";
import { latencyVersion, onLatency, reset, stats, TRACKED } from "../latency";

const LABELS: Record<string, string> = {
  complete: "Completion",
  completionDetails: "Completion docs",
  hover: "Type info",
  syntax: "Syntax errors",
  diagnostics: "Type check",
};

export function TypingPanel() {
  useSyncExternalStore(onLatency, latencyVersion);
  const found = stats();
  const rows = TRACKED.filter((kind) => found[kind]);
  return (
    <div className="group">
      <div className="option">
        <div className="about">
          <div className="title">Typing performance</div>
          <div className="hint">Round trip of the last 200 requests of each kind. p50 is the typical answer, p95 the slow ones.</div>
          <pre style={{ whiteSpace: "pre-wrap", userSelect: "text", fontSize: "calc(11px * var(--ui-scale))", margin: "6px 0 0" }}>
            {rows.length
              ? rows.map((kind) => {
                const { count, p50, p95 } = found[kind];
                return `${LABELS[kind].padEnd(16)} p50 ${Math.round(p50)} ms   p95 ${Math.round(p95)} ms   (${count})`;
              }).join("\n")
              : "Nothing measured yet. Type in a TypeScript file."}
          </pre>
        </div>
        <button className="action" onClick={reset}>Reset</button>
      </div>
    </div>
  );
}
