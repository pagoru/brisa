/** The settings of the server, by section, each with what it does. And other storage where it can put old files. */
import { useState, type FormEvent } from "react";
import { ask as confirm } from "@brisa/parts/dialog";
import { chevron } from "@brisa/parts/icons";
import { addTier, removeTier, restart, sections, setSection, tiers, type Section, type Server, type Tier } from "./admin";
import { Head } from "./Access";
import type { Connection } from "./api";
import { many, size } from "./format";
import { changed, fail, lockOf, useS3 } from "./use";

const KINDS: Record<string, string> = { s3: "Amazon S3", minio: "MinIO", azure: "Azure", gcs: "Google Cloud" };
/** `notify_webhook:shop` as “Notify webhook, shop”. */
const titled = (id: string) => (id[0].toUpperCase() + id.slice(1)).replaceAll("_", " ").replace(":", ", ");

export function Config({ c, server }: { c: Connection; server: Server }) {
  const { value, error } = useS3(c.id, () => Promise.all([sections(c.id), tiers(c.id)]), ["config"]);
  const [open, setOpen] = useState(""), [waits, setWaits] = useState(false), [busy, setBusy] = useState(false), [adding, setAdding] = useState(false);
  const off = !!lockOf(c);
  if (error) return <div className="db-error">{error}</div>;
  if (!value) return <div className="db-note">Reading…</div>;
  const again = () => { setBusy(true); void restart(c.id).then(() => (setWaits(false), changed(c.id)), fail).finally(() => setBusy(false)); };
  const drop = async (t: Tier) => { if (await confirm(`Remove ${t.name}?`, { title: "Other storage", kind: "warning", okLabel: "Remove" })) void removeTier(c.id, t.name).then(() => changed(c.id), fail); };
  return (
    <div className="s3-admin">
      {waits && <div className="s3-health soon"><i /><div><b>Restart the server to use the new settings</b><span className="hint">Nobody can read or write files for a few seconds.</span></div>{server === "minio" && <button className="db-button" disabled={busy} onClick={again}>{busy ? "Restarting…" : "Restart"}</button>}</div>}
      <Head title="Settings of the server" about="They are saved in the server, for all who use it. Those that a variable of the server sets can only change there." />
      {value[0].map((s) => (
        <section key={s.id} className="s3-section">
          <button className="s3-fold" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? "" : s.id)}>{chevron(open === s.id)}<b>{titled(s.id)}</b><span className="hint">{s.about}</span></button>
          {open === s.id && <Fields key={JSON.stringify(s.settings)} s={s} off={off} onSave={(values) => void setSection(c.id, s.id, values).then((later) => { if (later) setWaits(true); changed(c.id); }, fail)} />}
        </section>
      ))}
      <Head title="Other storage" about="Cheaper storage where the server can put files that are rarely used. They still open from here."><button className="db-button" disabled={off} onClick={() => setAdding(!adding)}>Add…</button></Head>
      {adding && <NewTier onCancel={() => setAdding(false)} onDone={(t, key, secret) => void addTier(c.id, t, key, secret).then(() => (setAdding(false), changed(c.id)), fail)} />}
      {value[1].map((t) => <div key={t.name} className="s3-tier"><div><b>{t.name}</b><span className="hint">{KINDS[t.kind] ?? t.kind}, {t.bucket}. {many(t.files, "file")}, {size(t.size)}.</span></div><button className="db-button" disabled={off || t.files > 0} title={t.files ? "It has files, so it cannot go" : undefined} onClick={() => void drop(t)}>Remove…</button></div>)}
      {!value[1].length && !adding && <p className="hint">None.</p>}
    </div>
  );
}

function Fields({ s, off, onSave }: { s: Section; off: boolean; onSave: (values: Record<string, string>) => void }) {
  const [values, setValues] = useState(() => Object.fromEntries(s.settings.map((o) => [o.key, o.value])));
  const news = Object.fromEntries(s.settings.filter((o) => values[o.key] !== o.value).map((o) => [o.key, values[o.key]])), dirty = Object.keys(news).length > 0;
  return (
    <form className="s3-fields" onSubmit={(e) => (e.preventDefault(), dirty && onSave(news))}>
      {s.settings.map((o) => {
        const p = { "aria-label": o.key, disabled: off || !!o.env };
        return (
          <label key={o.key}><code>{o.key}</code>
            <span>{o.value === "on" || o.value === "off" ? <select {...p} value={values[o.key]} onChange={(e) => setValues({ ...values, [o.key]: e.target.value })}><option value="on">On</option><option value="off">Off</option></select> : <input {...p} type={o.secret ? "password" : "text"} autoComplete="off" spellCheck={false} value={values[o.key]} onChange={(e) => setValues({ ...values, [o.key]: e.target.value })} />}
              <span className="hint">{o.about}{o.env && ` Set by ${o.env}.`}</span></span></label>
        );
      })}
      <div className="db-buttons"><button className="db-button main" disabled={!dirty}>Save</button></div>
    </form>
  );
}

function NewTier({ onCancel, onDone }: { onCancel: () => void; onDone: (t: Omit<Tier, "files" | "size">, key: string, secret: string) => void }) {
  const [t, setT] = useState<Omit<Tier, "files" | "size">>({ name: "", kind: "s3", address: "https://s3.amazonaws.com", bucket: "" }), [key, setKey] = useState(""), [secret, setSecret] = useState("");
  const field = (label: string, value: string, set: (text: string) => void, more = {}) => <label><span>{label}</span><input aria-label={label} required value={value} spellCheck={false} autoComplete="off" onChange={(e) => set(e.target.value)} {...more} /></label>;
  return (
    <form className="s3-fields" onSubmit={(e: FormEvent) => (e.preventDefault(), onDone(t, key, secret))}>
      <label><span>Kind</span><select value={t.kind} onChange={(e) => setT({ ...t, kind: e.target.value })}><option value="s3">Amazon S3</option><option value="minio">MinIO</option></select></label>
      {field("Name", t.name, (name) => setT({ ...t, name: name.toUpperCase().replace(/[^A-Z0-9_-]/g, "-") }), { placeholder: "COLD" })}
      {field("Address", t.address, (address) => setT({ ...t, address }))}
      {field("Bucket", t.bucket, (bucket) => setT({ ...t, bucket }))}
      {field("Access key", key, setKey)}
      {field("Secret", secret, setSecret, { type: "password" })}
      <div className="db-buttons"><button type="button" className="db-button" onClick={onCancel}>Cancel</button><button className="db-button main">Add</button></div>
    </form>
  );
}
