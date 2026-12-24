/** Looks for what usually goes wrong in Deno KV, which checks nothing by itself, and adds entries to try things with. */
import { useEffect, useState } from "react";
import { message } from "@brisa/parts/dialog";
import { failure, said } from "@brisa/parts/database/format";
import { changed } from "../krv/api";
import { fail } from "../krv/use";
import { shortKey } from "@brisa/core/kv/value";
import { kvFill, kvTest, type KvCheck, type KvInfo, type KvNode } from "./api";

type Props = { id: string; project: KvInfo; nodes: KvNode[]; onEntry: (key: string) => void; onCopy: (then?: (id: string) => Promise<unknown>) => Promise<void> };
const SIGN = { good: "✓", bad: "!", off: "–" };

export function Test({ id, project, nodes, onEntry, onCopy }: Props) {
  const [checks, setChecks] = useState<KvCheck[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const many = nodes.filter((n) => n.count > 1);
  const most = many.reduce<KvNode | undefined>((a, b) => (a && a.count >= b.count ? a : b), undefined);
  const [chosen, setPrefix] = useState("");
  const prefix = chosen || most?.prefix || "";
  const [count, setCount] = useState(20);
  const run = async () => {
    setBusy(true);
    setError("");
    await kvTest(id).then(setChecks, (e) => setError(said(failure(e))));
    setBusy(false);
  };
  useEffect(() => void (project.database && run()), []);
  const fill = (to: string) => kvFill(to, prefix, count);
  const bad = checks?.filter((c) => c.state === "bad").length;
  if (!project.database) return <div className="kp-page"><p className="hint">There is no database to test yet.</p></div>;
  return (
    <div className="kp-page">
      <div className="kp-head">
        <button className="db-button main" disabled={busy} onClick={() => void run()}>{busy ? "Testing…" : "Test Again"}</button>
        <span className={bad ? "" : "hint"}>{checks && !busy && (bad ? `${bad} ${bad === 1 ? "thing" : "things"} to look at.` : "All is well.")}</span>
        <span className="hint">It reads every entry and changes nothing.</span>
      </div>
      {error && <div className="db-error">{error}</div>}
      <div className="kp-checks">
        {checks?.map((c) => (
          <div key={c.name} className="kp-check">
            <span className={`kp-sign ${c.state}`} role="img" aria-label={c.state === "bad" ? "Problem" : c.state === "good" ? "Good" : "Not checked"}>{SIGN[c.state]}</span>
            <div>
              <b>{c.name}</b> <span className="hint">{c.text}</span>
              {c.rows.map((r) => <div key={r.text}>{shortKey(r.text)} <button className="krv-link kd-inline" onClick={() => onEntry(r.key)}>Show</button></div>)}
            </div>
          </div>
        ))}
      </div>
      <h4>Test entries</h4>
      <p className="hint">Made-up entries like the ones there are: the same fields, new ids, and the entries that find them.</p>
      <div className="kp-head">
        <input type="number" min={1} max={500} aria-label="How many entries" value={count} onChange={(e) => setCount(Math.min(500, Math.max(1, Number(e.target.value) || 1)))} />
        <span>more in</span>
        <select aria-label="Prefix" value={prefix} onChange={(e) => setPrefix(e.target.value)}>{many.map((n) => <option key={n.prefix}>{n.prefix}</option>)}</select>
        {!project.copy && <button className="db-button main" disabled={!many.length} onClick={() => void onCopy(fill)}>Add to a Copy</button>}
        {!project.remote && !project.options.readOnly && <button className={project.copy ? "db-button main" : "db-button"} disabled={!many.length} onClick={() => void fill(id).then((n) => (changed(id), message(`${n} entries added to ${project.database}.`, { title: "Test" })), fail)}>{project.copy ? "Add" : "Add Here"}</button>}
      </div>
    </div>
  );
}
