/** The server of a database: what it runs now, how full it is, and what its tables take. */
import { useEffect, useState } from "react";
import { size } from "@brisa/parts/http/body";
import { failure, said } from "@brisa/parts/database/format";
import { myServer, myStop, type MyProject, type MyServer } from "./api";
import { useSure } from "./sure";
import { fail } from "./use";

const span = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : s < 172800 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} days`);

export function Server({ id, project }: { id: string; project: MyProject }) {
  const [now, setNow] = useState<MyServer>();
  const [error, setError] = useState("");
  const sure = useSure();
  const read = () => void myServer(id).then((s) => (setNow(s), setError("")), (e) => setError(said(failure(e))));
  useEffect(() => {
    read();
    const timer = setInterval(read, 2000);
    return () => clearInterval(timer);
  }, [id]);
  if (!now) return <div className="kp-page">{error ? <div className="db-error">{error}</div> : <p className="hint">Asking the server…</p>}</div>;
  const total = now.tables.reduce((n, t) => n + t.data + t.index, 0);
  const stop = async (q: MyServer["running"][number]) => {
    if (await sure({ always: !q.mine, text: `Stop the query of ${q.user}, from ${q.from}? What it changed is taken back.`, ok: "Stop" })) await myStop(id, q.id).then(read, fail);
  };
  return (
    <div className="kp-page">
      <div className="kp-head"><b>{now.version}</b><span className="hint">up {span(now.up)}, {now.connections} of {now.most} connections, {project.server.tls}{project.server.ssh && `, through ${project.server.ssh.host}`}</span></div>
      {error && <div className="db-error">{error}</div>}
      <h4>Running now</h4>
      {now.running.length === 0 ? <p className="hint">Nothing. It shows here as soon as a query takes longer than a moment.</p> : (
        <table className="kp-table my-running">
          <thead><tr><th>Who</th><th>Query</th><th>Doing</th><th className="num">For</th><th /></tr></thead>
          <tbody>
            {now.running.map((r) => (
              <tr key={r.id}>
                <td>{r.mine ? "Brisa" : r.user} <span className="hint">{r.from}</span></td>
                <td><div className="my-sql" title={r.what}>{r.what}</div></td>
                <td className={/lock/i.test(r.state) ? "db-warn" : "hint"}>{r.state}</td>
                <td className="num">{span(r.seconds)}</td>
                <td className="kp-acts"><button className="db-button" onClick={() => void stop(r)}>Stop</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h4>Tables</h4>
      <p className="hint">{size(total)} in all. MySQL estimates the rows of big tables.</p>
      <table className="kp-table my-sizes">
        <thead><tr><th>Table</th><th /><th className="num">Rows</th><th className="num">Data</th><th className="num">Indexes</th></tr></thead>
        <tbody>
          {[...now.tables].sort((a, b) => b.data + b.index - a.data - a.index).map((t) => (
            <tr key={t.name}><td>{t.name}</td><td><div className="my-part" style={{ width: `${Math.max(1, ((t.data + t.index) / (total || 1)) * 100)}%` }} /></td><td className="num">{t.rows}</td><td className="num">{size(t.data)}</td><td className="num">{size(t.index)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
