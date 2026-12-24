/** What is known of the selected file: how it looks, its address, how it is served and its old versions. */
import { useEffect, useState } from "react";
import { Text } from "@brisa/parts/database/Parts";
import { fileIcon, folderIcon } from "@brisa/parts/icons";
import { setting } from "@brisa/parts/settings/store";
import { head, measure, preview, setHead, type Connection, type Entry } from "./api";
import { isImage, isText, many, nameOf, size, when } from "./format";
import { urlOf } from "./kinds";
import { changed, fail, lockOf, useS3 } from "./use";

type Props = {
  c: Connection;
  bucket: string;
  prefix: string;
  picked: { key: string; folder: boolean; entry?: Entry }[];
  onEdit: (key: string) => void;
  onShare: (key: string) => void;
  onDownload: (keys: string[]) => void;
  onDelete: (keys: string[]) => void;
  onRestore: (key: string, version?: string) => void;
};

export function Details(p: Props) {
  const [one] = p.picked;
  if (!one) return <aside className="s3-side"><div className="db-note db-long">Select a file to see it here.</div></aside>;
  if (p.picked.length > 1 || one.folder) return <Several {...p} />;
  return <One key={one.key} {...p} entry={one.entry!} />;
}

function Several({ c, bucket, picked, onDownload, onDelete }: Props) {
  const keys = picked.map((r) => r.key), one = picked.length === 1;
  const { value } = useS3(c.id, () => measure(c.id, bucket, keys), [bucket, ...keys]);
  return (
    <aside className="s3-side">
      <div className="s3-pic">{one ? folderIcon(false) : <b>{picked.length}</b>}</div>
      <h4>{one ? nameOf(keys[0]).slice(0, -1) : many(picked.length, "item")}</h4>
      <p className="hint">{value ? `${many(value.files, "file")}${one ? " in it" : " in all"}, ${size(value.size)}` : "Counting…"}</p>
      <div className="s3-acts"><button className="db-button" onClick={() => onDownload(keys)}>Download…</button><button className="db-button" disabled={c.readOnly} onClick={() => onDelete(keys)}>Delete…</button></div>
      {one && <Address label="Key" text={keys[0]} />}
    </aside>
  );
}

function Address({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (copied) { const t = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(t); } }, [copied]);
  return <div className="s3-line"><span className="hint">{label}</span><button className="s3-copy" title={`${text}\nClick to copy`} onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}>{copied ? "Copied" : text}</button></div>;
}

const CACHES: [string, string][] = [["", "Not said"], ["no-cache", "Ask each time"], ["public, max-age=3600", "1 hour"], ["public, max-age=31536000, immutable", "1 year, never changes"]];

function One({ c, bucket, entry, onEdit, onShare, onDownload, onDelete, onRestore }: Props & { entry: Entry }) {
  const { key, gone } = entry, lock = lockOf(c);
  const [version, setVersion] = useState<string>();
  const { value: h, error } = useS3(c.id, () => head(c.id, bucket, key), [bucket, key]);
  const big = entry.size > setting("s3.previewSize") * 1e6, [asked, setAsked] = useState(false);
  const looks = (isImage(key) || isText(key)) && (!gone || !!version);
  const { value: seen } = useS3(c.id, () => looks && (!big || asked) ? preview(c.id, bucket, key, version) : Promise.resolve({ kind: "none" as const }), [bucket, key, version, asked]);
  const set = (part: Parameters<typeof setHead>[3]) => void setHead(c.id, bucket, [key], part).then(() => changed(c.id), fail);
  const [adding, setAdding] = useState(false);
  return (
    <aside className="s3-side">
      <div className="s3-pic" data-kind={seen?.kind}>
        {seen?.kind === "image" ? <img src={seen.url} alt={nameOf(key)} draggable={false} /> : seen?.kind === "text" ? <pre>{seen.text.slice(0, 1500)}</pre> : fileIcon(key)}
        {looks && big && !asked && <button className="db-button" onClick={() => setAsked(true)}>Show ({size(entry.size)})</button>}
      </div>
      <h4>{nameOf(key)}</h4>
      <p className="hint">{gone ? `Deleted ${when(entry.modified)}` : `${size(entry.size)}, ${when(entry.modified)}`}</p>
      {gone
        ? <div className="s3-acts"><button className="db-button main" disabled={!!lock} title={lock || undefined} onClick={() => onRestore(key)}>Restore</button></div>
        : (
          <div className="s3-acts">
            {isText(key) && <button className="db-button" onClick={() => onEdit(key)}>{lock ? "View" : "Edit"}</button>}
            <button className="db-button" onClick={() => onShare(key)}>Share Link…</button>
            <button className="db-button" onClick={() => onDownload([key])}>Download…</button>
            <button className="db-button" disabled={!!lock} title={lock || undefined} onClick={() => onDelete([key])}>Delete…</button>
          </div>
        )}
      {error && !gone && <div className="db-error">{error}</div>}
      {h && !gone && (
        <>
          <Address label={c.sites[bucket] ? "Address" : "Address, if it is public"} text={urlOf(c, bucket, key)} />
          <Address label="Key" text={key} />
          <h5>How browsers get it</h5>
          <div className="s3-line"><span className="hint">Type</span>{lock ? <code>{h.type}</code> : <Text label="Type" value={h.type} onDone={(type) => type && set({ type })} />}</div>
          <div className="s3-line"><span className="hint">Browser cache</span>
            <select aria-label="Browser cache" disabled={!!lock} value={h.cache} onChange={(e) => set({ cache: e.target.value })}>{!CACHES.some(([v]) => v === h.cache) && <option>{h.cache}</option>}{CACHES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>
          </div>
          <label className="s3-line"><span className="hint">As download</span><input type="checkbox" disabled={!!lock} checked={h.attachment} onChange={(e) => set({ attachment: e.target.checked })} /></label>
          <h5>Metadata {!lock && !adding && <button className="krv-link kd-inline" onClick={() => setAdding(true)}>Add</button>}</h5>
          {!h.meta.length && !adding && <span className="hint">None</span>}
          {h.meta.map(([k, v], i) => <div key={k} className="s3-line"><span className="hint">{k}</span>{lock ? <code>{v}</code> : <Text label={k} value={v} placeholder="Empty removes it" onDone={(to) => set({ meta: h.meta.flatMap((m, j) => j !== i ? [m] : to ? [[k, to] as [string, string]] : []) })} />}</div>)}
          {adding && <form className="s3-add" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget), k = String(d.get("k")).trim().toLowerCase().replace(/[^a-z0-9-]/g, "-"), v = String(d.get("v")).trim(); setAdding(false); if (k && v) set({ meta: [...h.meta.filter(([o]) => o !== k), [k, v]] }); }}><input name="k" autoFocus placeholder="name" aria-label="Name" spellCheck={false} /><input name="v" placeholder="value" aria-label="Value" spellCheck={false} /><button className="db-button">Add</button></form>}
        </>
      )}
      {h?.versions && (
        <>
          <h5>Versions</h5>
          {h.versions.map((v) => (
            <div key={v.id} className="s3-version" aria-current={version === v.id || (!version && v.latest) || undefined}>
              <button disabled={v.gone} title={v.gone ? undefined : "Look at this one"} onClick={() => setVersion(v.latest ? undefined : v.id)}><span>{when(v.modified)}</span><span className="hint">{v.gone ? "deleted" : `${size(v.size)}${v.latest ? ", now" : ""}`}</span></button>
              {!v.latest && !v.gone && <button className="db-button" disabled={!!lock} title={lock || "Makes it the newest one. The others stay."} onClick={() => (setVersion(undefined), onRestore(key, v.id))}>Restore</button>}
            </div>
          ))}
        </>
      )}
    </aside>
  );
}
