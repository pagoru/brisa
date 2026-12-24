/** Folders of the project that go to a bucket, such as a built site. What changes shows before anything is sent. */
import { useEffect, useState } from "react";
import { ask as confirm } from "@brisa/parts/dialog";
import { Line, Part, Text } from "@brisa/parts/database/Parts";
import { NameDialog, type Question } from "@brisa/parts/git/popups";
import { failure, said } from "@brisa/parts/database/format";
import { fileIcon } from "@brisa/parts/icons";
import { useProject } from "@brisa/parts/project";
import { compare, saveSync, sync, syncJobs, type Connection, type SyncChange, type SyncJob } from "./api";
import { many, size } from "./format";
import { transfer } from "./transfers";
import { fail, lockOf, useS3 } from "./use";

const SAID = { new: "New", changed: "Changed", gone: "Only in the bucket" };

export function Sync({ c, bucket }: { c: Connection; bucket: string }) {
  const { root } = useProject();
  const { value: jobs, error } = useS3(c.id, () => syncJobs(root, c.id));
  const [question, setQuestion] = useState<Question>();
  const [own, setOwn] = useState<SyncJob[]>();
  useEffect(() => { if (jobs) setOwn(jobs); }, [JSON.stringify(jobs)]);
  if (error) return <div className="db-error">{error}</div>;
  if (!own) return <div className="db-note">Reading…</div>;
  const keep = (next: SyncJob[]) => (setOwn(next), void saveSync(root, c.id, next).catch(fail));
  const here = own.map((job, i) => ({ job, i })).filter(({ job }) => job.bucket === bucket);
  const add = () => setQuestion({ title: "Folder of the project", placeholder: "dist", spaces: true, ok: "Add", run: (folder) => keep([...own, { folder: folder.trim().replace(/^\.?\/+|\/+$/g, ""), bucket, prefix: "", remove: false, cache: "" }]) });
  return (
    <div className="kp-page ko">
      <p>Sends a folder of the project to this bucket, such as a built site or pictures that the app needs. Only what differs is sent, and it shows first. The list is in <code>brisa.json</code>, so the project shares it.</p>
      {here.map(({ job, i }) => <Job key={i} c={c} job={job} root={root} onChange={(part) => keep(own.map((o, j) => (j === i ? { ...o, ...part } : o)))} onRemove={() => keep(own.filter((_, j) => j !== i))} />)}
      <div className="db-buttons s3-gap"><button className={`db-button${here.length ? "" : " main"}`} onClick={add}>Add a Folder…</button></div>
      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
    </div>
  );
}

function Job({ c, job, root, onChange, onRemove }: { c: Connection; job: SyncJob; root: string; onChange: (part: Partial<SyncJob>) => void; onRemove: () => void }) {
  const [found, setFound] = useState<{ changes: SyncChange[]; same: number }>();
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const lock = lockOf(c);
  useEffect(() => setFound(undefined), [JSON.stringify(job)]);
  const look = async () => {
    setBusy(true);
    setError("");
    await compare(root, c.id, job).then((f) => (setFound(f), setOff(new Set())), (e) => setError(said(failure(e))));
    setBusy(false);
  };
  const list = found?.changes.filter((f) => job.remove || f.what !== "gone") ?? [], chosen = list.filter((f) => !off.has(f.path));
  const goes = chosen.filter((f) => f.what === "gone").length, sends = chosen.length - goes;
  const summary = [sends && `Upload ${many(sends, "File")}`, goes && `Delete ${goes}`].filter(Boolean).join(", ");
  const start = async () => {
    if ((c.stage === "production" || goes) && !await confirm(`${summary} in ${job.bucket}${c.stage === "production" ? ", which is production" : ""}?`, { title: "Sync", kind: "warning", okLabel: "Sync" })) return;
    transfer(`Sync ${job.folder} to ${job.bucket}`, { id: c.id, bucket: job.bucket, prefix: job.prefix }, chosen.length, chosen.reduce((n, f) => n + (f.what === "gone" ? 0 : f.size), 0), (run) => sync(run, root, c.id, job, chosen));
    setFound(undefined);
  };
  return (
    <Part title={job.folder} scope={`to ${job.bucket}/${job.prefix}`}>
      <Line label="Folder" hint="In the project."><Text label="Folder" value={job.folder} onDone={(folder) => folder && onChange({ folder })} /></Line>
      <Line label="Goes in" hint="A folder of the bucket. Empty is the top."><Text label="Goes in" value={job.prefix} placeholder="The top of the bucket" onDone={(to) => onChange({ prefix: to && `${to.replace(/^\/+|\/+$/g, "")}/` })} /></Line>
      <Line label="Browser cache" hint="Files with a hash in their name can be kept for a year, as they never change.">
        <select aria-label="Browser cache" value={job.cache} onChange={(e) => onChange({ cache: e.target.value })}><option value="">Not said</option><option value="no-cache">Ask each time</option><option value="hashed">A year for names with a hash, the others ask</option></select>
      </Line>
      <Line label="Delete the rest" hint="Files in the bucket that are not in the folder."><input type="checkbox" aria-label="Delete the rest" checked={job.remove} onChange={(e) => onChange({ remove: e.target.checked })} /></Line>
      {error && <div className="db-error krv-error">{error}</div>}
      {found && (
        <div className="s3-diff">
          <div className="hint">{list.length ? `${many(list.length, "difference")}, ${many(found.same, "file")} the same` : `Nothing to send: ${many(found.same, "file")} the same.`}</div>
          {list.map((f) => (
            <label key={f.path} className={`s3-change ${f.what}`}>
              <input type="checkbox" checked={!off.has(f.path)} onChange={() => setOff((now) => { const next = new Set(now); if (!next.delete(f.path)) next.add(f.path); return next; })} />
              {fileIcon(f.path)}<span className="db-cut">{f.path}</span><span className="hint s3-num">{size(f.size)}</span><span className="s3-what-now">{f.what === "gone" ? "Delete" : SAID[f.what]}</span>
            </label>
          ))}
        </div>
      )}
      <div className="db-buttons s3-gap">
        {chosen.length > 0 && <button className="db-button main" disabled={!!lock} title={lock || undefined} onClick={() => void start()}>{summary}</button>}
        <button className="db-button" disabled={busy} onClick={() => void look()}>{busy ? "Comparing…" : found ? "Compare Again" : "Compare"}</button>
        <button className="db-button" onClick={onRemove}>Remove</button>
      </div>
    </Part>
  );
}
