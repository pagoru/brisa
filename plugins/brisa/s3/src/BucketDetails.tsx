/** What a bucket itself is set to. Each change is made at once. */
import { useState } from "react";
import { ask as confirm } from "@brisa/parts/dialog";
import { Line, Part, Text } from "@brisa/parts/database/Parts";
import { useProject } from "@brisa/parts/project";
import { abort, count, details, save, setDetails, type Connection, type Details } from "./api";
import { many, size, when } from "./format";
import { GiveAccess } from "./GiveAccess";
import { KINDS } from "./kinds";
import { rightsIn, verbs } from "./rights";
import { useMe } from "./S3Card";
import { WhoGetsIn } from "./Server";
import { changed, fail, lockOf, useS3 } from "./use";

const METHODS = ["GET", "PUT", "POST", "DELETE", "HEAD"];

export function BucketDetails({ c, bucket, onDelete }: { c: Connection; bucket: string; onDelete: () => void }) {
  const { root } = useProject();
  const { value: d, error } = useS3(c.id, () => details(c.id, bucket), [bucket]);
  const [total, setTotal] = useState<{ files: number; size: number }>(), [busy, setBusy] = useState(false);
  const who = useMe(c), [giving, setGiving] = useState(false);
  const rights = who?.policies.length ? rightsIn([who.policies[0]], bucket, who.policies[1] ? [who.policies[1]] : undefined) : [];
  const lock = lockOf(c), off = !!lock;
  if (error) return <div className="db-error">{error}</div>;
  if (!d) return <div className="db-note">Reading…</div>;
  const set = (part: Partial<Details>) => void setDetails(c.id, bucket, part).then(() => changed(c.id), fail);
  const open = async (to: "public" | "private") => {
    if (to === "public" && !await confirm(`Anyone will read every file of ${bucket}, without a key.`, { title: "Make public", kind: "warning", okLabel: "Make Public" })) return;
    set({ public: to });
  };
  const versions = async (on: boolean) => {
    if (!on && !await confirm("New changes will not keep the old file. The versions that are there stay.", { title: "Versions", kind: "warning", okLabel: "Turn Off" })) return;
    set({ versions: on ? "on" : "off" });
  };
  const { cors, expiry } = d;
  const stale = d.unfinished.reduce((n, u) => n + u.size, 0);
  return (
    <div className="kp-page ko">
      {lock && <p className="hint">{lock}</p>}
      <Part title={bucket} scope={`${d.region === "auto" ? KINDS[c.kind].name : d.region}${d.created ? ", " : ""}${d.created ? `since ${when(d.created).slice(0, 10)}` : ""}`}>
        <Line label="Size" hint="Reads the name of every file, so it takes a while in a large one.">
          {total ? <span>{many(total.files, "file")}, {size(total.size)}</span> : <button className="db-button" disabled={busy} onClick={() => { setBusy(true); void count(c.id, bucket).then(setTotal, fail).finally(() => setBusy(false)); }}>{busy ? "Counting…" : "Count"}</button>}
        </Line>
        <Line label="Address of its files" hint="Where people get them, such as a CDN or a domain of yours. Copy Address uses it. ">
          <Text label="Address of its files" value={c.sites[bucket] ?? ""} placeholder="https://cdn.my-shop.example" onDone={(to) => { const sites = { ...c.sites, [bucket]: to }; if (!to) delete sites[bucket]; void save(root, { ...c, sites }).then(() => { c.sites = sites; changed(c.id); }, fail); }} />
        </Line>
      </Part>
      <Part title="Who reads it">
        <Line label="Public" hint={d.public === "elsewhere" ? c.kind === "r2" ? "R2 sets it in Cloudflare’s dashboard, with a domain or an r2.dev address." : "This storage does not say it, or these keys may not see it." : d.public === "public" ? "Anyone gets the files with their address." : "Only with a key or a share link."}>
          {d.public === "elsewhere" ? <span>Not known here</span> : <select aria-label="Public" disabled={off} value={d.public} onChange={(e) => void open(e.target.value as "public" | "private")}><option value="private">Private</option><option value="public">Public, to read</option></select>}
        </Line>
        <Line label="Sites that may use it" hint={<>Pages in a browser need this to read or upload files with <code>fetch</code> (CORS).</>}>
          {!cors ? <span>Not known here</span> : <div className="s3-rules">
            {cors.map((rule, i) => (
              <div key={i} className="s3-rule">
                <Text label="Site" value={rule.origins.join(", ")} onDone={(to) => set({ cors: cors.flatMap((r, j) => j !== i ? [r] : to ? [{ ...r, origins: to.split(/[\s,]+/) }] : []) })} />
                <span>{METHODS.map((m) => <label key={m}><input type="checkbox" disabled={off} checked={rule.methods.includes(m)} onChange={(e) => set({ cors: cors.map((r, j) => (j === i ? { ...r, methods: METHODS.filter((o) => (o === m ? e.target.checked : r.methods.includes(o))) } : r)) })} />{m}</label>)}</span>
                <button className="db-button" disabled={off} onClick={() => set({ cors: cors.filter((_, j) => j !== i) })}>Remove</button>
              </div>
            ))}
            <div className="db-buttons">
              <button className="db-button" disabled={off} onClick={() => set({ cors: [...cors, { origins: ["http://localhost:8000"], methods: ["GET", "PUT"] }] })}>Allow a Site</button>
            </div>
          </div>}
        </Line>
      </Part>
      {who && who.policies.length > 0 && <Part title={who.admin ? "Who gets in" : "What these keys may do"} scope={who.admin ? undefined : `They are of ${who.name}`}>
        {who.admin
          ? <Line label="Users and keys" hint="Each one with what it can do here. Server has all of them."><div className="s3-rules"><WhoGetsIn c={c} bucket={bucket} open={d.public === "public"} /><div className="db-buttons"><button className="db-button main" disabled={off} onClick={() => setGiving(true)}>Give Access…</button></div></div></Line>
          : <Line label="In this bucket" hint="An admin of the server can change it."><div className="s3-rules">{rights.length ? rights.map((g) => <span key={g.folder}>Can {verbs(g)}{g.folder && `${verbs(g).includes(", but") ? "," : ""} in ${g.folder}`}.</span>) : <span>Nothing with its files.</span>}</div></Line>}
      </Part>}
      <Part title="What it keeps">
        <Line label="Old versions" hint={d.versions === "none" ? "This storage has none: what is replaced or deleted is gone." : "What is replaced or deleted can be brought back. They take room too."}>
          <input type="checkbox" aria-label="Old versions" disabled={off || d.versions === "none"} checked={d.versions === "on"} onChange={(e) => void versions(e.target.checked)} />
        </Line>
        <Line label="Delete by itself" hint="The storage does it, about once a day.">
          {!expiry ? <span>Not known here</span> : <div className="s3-rules">
            {expiry.map((rule, i) => (
              <div key={i} className="s3-rule">
                <span>{rule.old ? "Old versions in" : "Files in"}</span>
                <Text label="Folder" value={rule.prefix} placeholder="The whole bucket" onDone={(prefix) => set({ expiry: expiry.map((r, j) => (j === i ? { ...r, prefix } : r)) })} />
                <span>after</span><input className="s3-days" type="number" min={1} aria-label="Days" disabled={off} defaultValue={rule.days} onBlur={(e) => Number(e.target.value) >= 1 && Number(e.target.value) !== rule.days && set({ expiry: expiry.map((r, j) => (j === i ? { ...r, days: Math.round(Number(e.target.value)) } : r)) })} /><span>days</span>
                <button className="db-button" disabled={off} onClick={() => set({ expiry: expiry.filter((_, j) => j !== i) })}>Remove</button>
              </div>
            ))}
            <div className="db-buttons">
              <button className="db-button" disabled={off} onClick={() => set({ expiry: [...expiry, { prefix: "tmp/", days: 7, old: false }] })}>Add a Rule</button>
              {d.versions === "on" && !expiry.some((r) => r.old) && <button className="db-button" disabled={off} onClick={() => set({ expiry: [...expiry, { prefix: "", days: 30, old: true }] })}>For Old Versions</button>}
            </div>
          </div>}
        </Line>
        <Line label="Unfinished uploads" hint="Large files that stopped halfway. They do not show in Files, but take room.">
          {d.unfinished.length ? <><span>{many(d.unfinished.length, "upload")}, {size(stale)}, since {when(Math.min(...d.unfinished.map((u) => u.started))).slice(0, 10)}</span><button className="db-button" disabled={off} onClick={() => void abort(c.id, bucket, d.unfinished.map((u) => u.id)).then(() => changed(c.id), fail)}>Delete Them</button></> : <span>None</span>}
        </Line>
      </Part>
      {giving && <GiveAccess c={c} who="app" bucket={bucket} onClose={() => setGiving(false)} />}
      <Part title="Remove"><Line label="The bucket" hint="With every file in it. It asks for its name first."><button className="db-button" disabled={off} onClick={onDelete}>Delete Bucket…</button></Line></Part>
    </div>
  );
}
