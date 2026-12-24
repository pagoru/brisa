/** What the server is asked, as it happens. It helps to see why an app is refused. */
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { unwatch, watch, type Call } from "./admin";
import { Head } from "./Access";
import type { Connection } from "./api";
import { size } from "./format";
import { fail } from "./use";

const KEPT = 300;
const WHAT: Record<string, string> = {
  GetObject: "Download", HeadObject: "Look at a file", PutObject: "Upload", DeleteObject: "Delete", DeleteMultipleObjects: "Delete several", CopyObject: "Copy", ListObjectsV2: "List files", ListBuckets: "List buckets",
  HeadBucket: "Look at a bucket", GetBucketLocation: "Look at a bucket", NewMultipartUpload: "Start a large upload", PutObjectPart: "Upload a part", CompleteMultipartUpload: "Finish a large upload",
};
const answer = (n: number) => n === 403 ? "Not allowed" : n === 404 ? "Not there" : n === 503 ? "Too busy" : n >= 500 ? "Failed" : n >= 400 ? "Wrong request" : "Done";

export function Requests({ c }: { c: Connection }) {
  const [on, setOn] = useState(true), [bad, setBad] = useState(false), [text, setText] = useState("");
  const [all, setAll] = useState<Call[]>([]);
  useEffect(() => {
    if (!on) return;
    let gone = false, stop = () => {};
    const job = `watch ${crypto.randomUUID()}`;
    void listen<{ job: string; calls: Call[] }>("s3-call", ({ payload }) => payload.job === job && setAll((now) => [...payload.calls.reverse(), ...now].slice(0, KEPT))).then((un) => {
      if (gone) return un();
      stop = un;
      watch(c.id, job).catch((e) => gone || (setOn(false), fail(e)));
    });
    return () => { gone = true; stop(); void unwatch(job); };
  }, [c.id, on]);
  const shown = all.filter((r) => (!bad || r.status >= 400) && (!text || `${r.path} ${r.what} ${r.from}`.toLowerCase().includes(text.toLowerCase())));
  return (
    <div className="s3-admin">
      <Head title="Requests" about="What apps ask of the server now. Nothing is kept: they are gone when you leave."><button className="db-button" onClick={() => setOn(!on)}>{on ? "Pause" : "Go On"}</button><button className="db-button" disabled={!all.length} onClick={() => setAll([])}>Clear</button></Head>
      <div className="s3-filter"><input className="db-find" value={text} placeholder="Bucket, file or address" aria-label="Filter requests" onChange={(e) => setText(e.target.value)} /><label><input type="checkbox" checked={bad} onChange={(e) => setBad(e.target.checked)} /> Only what failed</label></div>
      <table className="s3-table s3-calls"><thead><tr><th>Time</th><th>What</th><th>Where</th><th>Answer</th><th>Took</th></tr></thead><tbody>
        {shown.map((r, i) => (
          <tr key={shown.length - i} className={r.status >= 400 ? "bad" : ""}>
            <td>{new Date(r.at).toTimeString().slice(0, 8)}</td><td title={r.what}>{WHAT[r.what] ?? r.what}</td><td title={`From ${r.from}`}>{r.path}{r.bytes > 0 && <span className="hint"> {size(r.bytes)}</span>}</td><td title={String(r.status)}>{answer(r.status)}</td><td>{r.ms < 10 ? r.ms.toFixed(1) : Math.round(r.ms)} ms</td>
          </tr>
        ))}
      </tbody></table>
      {!shown.length && <div className="db-note">{all.length ? "None of them." : on ? "Waiting for the first one…" : "Paused."}</div>}
    </div>
  );
}
