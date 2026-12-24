/** Tells whether a database is well, and fills it with rows to try things with. */
import { useEffect, useState } from "react";
import { message } from "@brisa/parts/dialog";
import { failure, said } from "@brisa/parts/database/format";
import { size } from "@brisa/parts/http/body";
import { changed, liteCompact, liteFill, liteTest, type LiteProblem, type LiteProject, type LiteTableInfo } from "./api";
import { fail } from "./use";

type Props = {
  id: string;
  project: LiteProject;
  tables: LiteTableInfo[];
  onRow: (table: string, where: string) => void;
  /** Makes a copy, does something on it and shows it. */
  onCopy: (then?: (id: string) => Promise<unknown>) => Promise<void>;
};
const SIGN = { good: "✓", bad: "!", off: "–" };

export function Test({ id, project, tables, onRow, onCopy }: Props) {
  const [checks, setChecks] = useState<LiteProblem[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [table, setTable] = useState("");
  const [count, setCount] = useState(20);
  const run = async () => {
    setBusy(true);
    setError("");
    await liteTest(id).then(setChecks, (e) => setError(said(failure(e))));
    setBusy(false);
  };
  useEffect(() => void (project.database && run()), []);
  const many = tables.filter((t) => !t.view);
  const fill = (to: string) => liteFill(to, table ? [table] : many.map((t) => t.name), count);
  const here = () => void fill(id).then((n) => (changed(id), message(`${n} rows added to ${project.database}.`, { title: "Test" })), fail);
  const compact = () => void liteCompact(id).then((n) => (changed(id), message(n > 0 ? `${project.database} is ${size(n)} smaller.` : "It was as small as it can be.", { title: "Test" })), fail);
  const bad = checks?.filter((c) => c.state === "bad").length;
  if (!project.database) return <div className="kp-page"><p className="hint">There is no database to test yet.</p></div>;
  return (
    <div className="kp-page">
      <div className="kp-head">
        <button className="db-button main" disabled={busy} onClick={() => void run()}>{busy ? "Testing…" : "Test Again"}</button>
        <span className={bad ? "" : "hint"}>{checks && !busy && (bad ? `${bad} ${bad === 1 ? "problem" : "problems"} found.` : "All is well.")}</span>
        <span className="hint">It reads every row and changes nothing.</span>
      </div>
      {error && <div className="db-error">{error}</div>}
      <div className="kp-checks">
        {checks?.map((c) => (
          <div key={c.name} className="kp-check">
            <span className={`kp-sign ${c.state}`} role="img" aria-label={c.state === "bad" ? "Problem" : c.state === "good" ? "Good" : "Not checked"}>{SIGN[c.state]}</span>
            <div>
              <b>{c.name}</b> <span className="hint">{c.text}</span>
              {c.rows.map((r) => <div key={r.text}>{r.text} <button className="krv-link kd-inline" onClick={() => onRow(r.table, r.where)}>Show</button></div>)}
            </div>
          </div>
        ))}
      </div>
      <h4>Test rows</h4>
      <p className="hint">Made-up rows that fit the tables: choices, relations and unique columns included.</p>
      <div className="kp-head">
        <input type="number" min={1} max={500} aria-label="How many rows" value={count} onChange={(e) => setCount(Math.min(500, Math.max(1, Number(e.target.value) || 1)))} />
        <span>rows in</span>
        <select aria-label="Table" value={table} onChange={(e) => setTable(e.target.value)}>
          <option value="">every table</option>
          {many.map((t) => <option key={t.name}>{t.name}</option>)}
        </select>
        {!project.copy && <button className="db-button main" onClick={() => void onCopy(fill)}>Add to a Copy</button>}
        {!project.options.readOnly && <button className={project.copy ? "db-button main" : "db-button"} onClick={here}>{project.copy ? "Add" : "Add Here"}</button>}
      </div>
      <h4>File</h4>
      <div className="kp-head">
        <button className="db-button" disabled={project.options.readOnly} onClick={compact}>Compact</button>
        <span className="hint">{size(project.size)}{project.free ? `, of which ${size(project.free)} is free space of deleted rows` : ", with no free space in it"}. SQLite {project.version}.</span>
      </div>
    </div>
  );
}
