/** Settings > Background tasks: how well the saved problems of the project work, and a way to forget them. */
import { useState, useSyncExternalStore } from "react";
import { clearProblemsCache } from "../editor/typescript";
import { cacheStats, cacheVersion, onCache } from "../problems/persist";

export function ProblemsCachePanel() {
  useSyncExternalStore(onCache, cacheVersion);
  const [freed, setFreed] = useState<number>();
  const { hits, rechecked, entries, loaded } = cacheStats();
  return (
    <div className="group">
      <div className="option">
        <div className="about">
          <div className="title">Problems cache</div>
          <div className="hint">
            Errors and warnings are saved per project, so they show at once when it opens. Only files that changed, and
            the files that import them, are checked again.
          </div>
          <pre style={{ whiteSpace: "pre-wrap", userSelect: "text", fontSize: "calc(11px * var(--ui-scale))", margin: "6px 0 0" }}>
            {`${loaded ? "Loaded from disk" : "Nothing loaded"}   ${entries} files saved\n`}
            {`${hits} files reused   ${rechecked} files checked again`}
            {freed !== undefined && `\nCleared ${(freed / 1024).toFixed(0)} KB`}
          </pre>
        </div>
        <button className="action" onClick={() => clearProblemsCache().then(setFreed)}>Clear problems cache</button>
      </div>
    </div>
  );
}
