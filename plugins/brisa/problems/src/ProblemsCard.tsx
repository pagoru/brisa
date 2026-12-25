import { useMemo, useState } from "react";
import { baseName, useProject } from "@brisa/parts/project";
import { useProblems } from "@brisa/parts/problems/store";
import { SlotOf } from "@brisa/parts/plugins/host/kit";

type Filter = "all" | "errors" | "warnings";

export function ProblemsCard() {
  const { root, openFile } = useProject();
  const { files, counts } = useProblems(root);
  const [filter, setFilter] = useState<Filter>("all");

  const groups = useMemo(
    () =>
      [...files]
        .map(([path, list]) => ({
          path,
          list: list.filter((p) => filter === "all" || (filter === "errors") === p.error),
        }))
        .filter((g) => g.list.length)
        .sort((a, b) => a.path.localeCompare(b.path)),
    [files, filter],
  );

  const tab = (value: Filter, label: string) => (
    <button className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>{label}</button>
  );

  return (
    <div className="problems-card">
      <SlotOf root={root} name="problems.top" />
      <div className="problems-bar">
        {tab("all", `All ${counts.errors + counts.warnings}`)}
        {tab("errors", `Errors ${counts.errors}`)}
        {tab("warnings", `Warnings ${counts.warnings}`)}
      </div>
      <div className="tree">
        {groups.length === 0 && <div className="center">No problems</div>}
        {groups.map(({ path, list }) => (
          <section key={path}>
            <div className="row problem-file" title={path} onClick={() => openFile(path)}>
              <strong>{baseName(path)}</strong>
              <span className="hint">{path.slice(root.length + 1, -baseName(path).length - 1)}</span>
              <span className="hint count">{list.length}</span>
            </div>
            {list.map((p, i) => (
              <div
                key={i}
                className="row problem"
                title={p.message}
                onClick={() => openFile(path, { line: p.line, column: p.column, length: Math.max(0, p.to - p.from) })}
              >
                <span className={p.error ? "dot errors" : "dot warnings"} />
                <span className="problem-message">{p.message}</span>
                <span className="hint">{p.line}:{p.column + 1}</span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
