/** The server itself, when these keys may manage it: its health, its buckets, who gets in, what happens now and its settings. */
import { open as pickFiles, save as pickFile } from "@tauri-apps/plugin-dialog";
import { useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { failure, said } from "@brisa/parts/database/format";
import { ask as confirm } from "@brisa/parts/dialog";
import { chevron, icons } from "@brisa/parts/icons";
import * as admin from "./admin";
import type { BucketUse } from "./admin";
import { Head, Keys, limitsOfKey, Permissions, policiesOf, policiesOfKey, Sides, Tr, useAccess, Users, type Props } from "./Access";
import type { Connection } from "./api";
import { Config } from "./Config";
import { many, size, when } from "./format";
import { GiveAccess, type Who } from "./GiveAccess";
import { hostOf } from "./kinds";
import { Requests } from "./Requests";
import { rightsIn, verbs } from "./rights";
import { StageMark, useWho } from "./S3Card";
import { changed, fail, lockOf, useS3, type Panels } from "./use";

const TABS = { overview: "Overview", buckets: "Buckets", users: "Users", keys: "Access Keys", permissions: "Permissions", requests: "Requests", settings: "Settings" };
export type ServerTab = keyof typeof TABS;
type PageProps = { c: Connection; tab?: ServerTab; narrow: boolean; panels: Panels; onPanels: (part: Partial<Panels>) => void; onBack?: () => void; onSetup: () => void; onBucket: (bucket: string) => void; onNew: () => void; onDelete: (bucket: string) => void };

export function ServerPage({ c, tab: first = "overview", narrow, panels, onPanels, onBack, onSetup, onBucket, onNew, onDelete }: PageProps) {
  const [tab, setTab] = useState<ServerTab>(first), [give, setGive] = useState<{ who: Who; bucket?: string }>();
  const { value: who, error: unmanaged } = useWho(c), server = who?.server;
  const lock = lockOf(c), props: Props = { c, narrow, onGive: (who, bucket) => setGive({ who, bucket }) };
  return (
    <div className="kp">
      <div className="db-bar kp-tabs" role="tablist">
        {onBack && <button className="kd-history" onClick={onBack}><span className="kp-back">{chevron(false)}</span>Connections</button>}
        {who?.admin && Object.entries(TABS).filter(([name]) => name !== "requests" || server === "minio").map(([name, label]) => <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name as ServerTab)}>{label}</button>)}
        <span className="db-gap" />
        <StageMark c={c} />
        <span className="hint db-cut s3-host">{c.name}, {hostOf(c)}</span>
        <button className="kd-small kp-panel" title="Settings of this connection" aria-label="Settings of this connection" onClick={onSetup}>{icons.settings}</button>
        <button className="kd-small kp-panel" title="Refresh" aria-label="Refresh" onClick={() => changed(c.id)}>{icons.reload}</button>
        {!onBack && <button className="kd-small kp-panel" aria-pressed={panels.left} title={`${panels.left ? "Hide" : "Show"} the list of buckets`} aria-label="the list of buckets" onClick={() => onPanels({ left: !panels.left })}>{icons.panelLeft}</button>}
      </div>
      {!who?.admin && (who || unmanaged ? <Unmanaged who={who} error={unmanaged} onAgain={() => changed(c.id)} onSetup={onSetup} /> : <div className="db-note">Reading…</div>)}
      {who?.admin && <>
      {lock && <p className="s3-lock hint">{lock}</p>}
      {tab === "overview" && <Overview {...props} onTab={setTab} onNew={onNew} />}
      {tab === "buckets" && <Buckets {...props} onBucket={onBucket} onNew={onNew} onDelete={onDelete} />}
      {tab === "users" && <Users {...props} />}
      {tab === "keys" && <Keys {...props} />}
      {tab === "permissions" && <Permissions {...props} />}
      {tab === "requests" && <Requests c={c} />}
      {tab === "settings" && <Config c={c} server={who.server} />}
      </>}
      {give && <GiveAccess c={c} who={give.who} bucket={give.bucket} onClose={() => setGive(undefined)} />}
    </div>
  );
}

/** Why the server does not show. */
const Unmanaged = ({ who, error, onAgain, onSetup }: { who?: admin.Me; error?: string; onAgain: () => void; onSetup: () => void }) => (
  <div className="kp-page ko">
    <div className="s3-health soon" role="status"><i /><div><b>{who ? "These keys may not manage the server" : "This server cannot be managed here"}</b><span className="hint">{who ? `They are of ${who.name}${who.policies.length ? "" : ", and may do less than that user"}. With the keys of the admin of ${admin.SERVERS[who.server]}, users, keys and permissions show here.` : error}</span></div></div>
    <div className="db-buttons"><button className="db-button main" onClick={onSetup}>{who ? "Change the Keys…" : "Settings…"}</button><button className="db-button" onClick={onAgain}>Try Again</button></div>
  </div>
);

const lasting = (seconds: number) => seconds > 172800 ? many(Math.floor(seconds / 86400), "day") : seconds > 7200 ? many(Math.floor(seconds / 3600), "hour") : many(Math.max(1, Math.floor(seconds / 60)), "minute");

function Overview({ c, onGive, onTab, onNew }: Props & { onTab: (tab: ServerTab) => void; onNew: () => void }) {
  const { value: i, error } = useS3(c.id, () => admin.info(c.id), ["info"]);
  const [busy, setBusy] = useState<"restart" | "heal">(), [did, setDid] = useState("");
  const off = !!lockOf(c);
  if (error) return <div className="db-error">{error}</div>;
  if (!i) return <div className="db-note">Reading…</div>;
  const drives = i.nodes.flatMap((n) => n.drives), bad = drives.filter((d) => d.state === "offline").length, healing = drives.filter((d) => d.state === "healing").length;
  const total = drives.reduce((n, d) => n + d.total, 0), used = drives.reduce((n, d) => n + d.used, 0);
  const health = bad > i.spare ? ["bad", `${many(bad, "drive")} do not answer`, "Some files cannot be read until they are back."]
    : bad ? ["soon", `${bad} of ${drives.length} drives ${bad === 1 ? "does" : "do"} not answer`, `No file is lost: ${i.spare} may fail in each set. Replace ${bad === 1 ? "it" : "them"} soon, and the server fills ${bad === 1 ? "it" : "them"} by itself.`]
      : healing ? ["soon", `${many(healing, "drive")} being filled again`, "All files can be read."]
        : ["good", "Everything works", i.spare ? `Up to ${many(i.spare, "drive")} may fail in each set without losing files.` : "There is one drive, so nothing protects the files if it fails. Keep backups elsewhere."];
  const run = async (what: "restart" | "heal", work: () => Promise<string>) => {
    setBusy(what);
    setDid("");
    await work().then(setDid, fail);
    setBusy(undefined);
    changed(c.id);
  };
  const restart = async () => { if (await confirm("Nobody can read or write files for a few seconds. Uploads that are on their way stop.", { title: `Restart ${c.name}`, kind: "warning", okLabel: "Restart" })) await run("restart", () => admin.restart(c.id).then(() => "It is running again.")); };
  const heal = () => run("heal", () => admin.heal(c.id).then((r) => `Looked at ${many(r.looked, "file")}. ${r.healed ? `${many(r.healed, "file")} repaired.` : "None is damaged."}`));
  const save = async () => { const path = await pickFile({ title: "Save who gets in", defaultPath: `${i.server}-access.zip` }); if (path) await admin.exportAll(c.id, path).then(() => setDid(`Saved to ${path}. It has the secrets of users, so keep it safe.`), fail); };
  const load = async () => {
    const path = await pickFiles({ title: "Read who gets in", filters: [{ name: "Zip", extensions: ["zip"] }] });
    if (typeof path === "string" && await confirm("Users, keys and permissions with the same name are replaced. Files are not touched.", { title: "Import", kind: "warning", okLabel: "Import" })) await admin.importAll(c.id, path).then(() => (setDid("Imported."), changed(c.id)), fail);
  };
  const start: [string, string, () => void, boolean?][] = [
    ["Connect an app", "Makes a key that only does what the app needs, and puts it in .env.", () => onGive("app"), true],
    ["Add a person", "With a password, and only the buckets you choose.", () => onGive("person"), true],
    ["Make a bucket", "A place for the files of one app or one purpose.", onNew, true],
    ["See who gets in", "Every key, with what it can do and when it ends.", () => onTab("keys")],
  ];
  return (
    <div className="kp-page ko">
      <div className={`s3-health ${health[0]}`} role="status"><i /><div><b>{health[1]}</b><span className="hint">{health[2]}</span></div></div>
      <Section title="What do you want to do?"><div className="s3-recipes">{start.map(([title, about, go, writes]) => <button key={title} type="button" disabled={writes && off} onClick={go}><b>{title}</b><span className="hint">{about}</span></button>)}</div></Section>
      <Section title="Space" scope={i.counted ? `Counted ${when(i.counted)}` : "Not counted yet"}>
        <progress className="s3-room" max={total} value={used} aria-label="Space in use" />
        <p>{size(used)} of {size(total)} in use. {many(i.files, "file")}{i.versions > i.files ? `, and ${many(i.versions - i.files, "old version")}` : ""}.</p>
      </Section>
      <Section title={i.nodes.length > 1 ? "Machines" : "Machine"} scope={`${admin.SERVERS[i.server]} ${i.version}`}>
        <table className="s3-table s3-nodes"><tbody>{i.nodes.map((n) => (
          <tr key={n.address}><td><b>{n.address}</b><span className="hint s3-about">{n.on ? `Running for ${lasting(n.uptime)}` : "Does not answer"}</span></td>
            <td><div className="s3-drives">{n.drives.map((d) => <span key={d.path} className={d.state} title={`${size(d.used)} of ${size(d.total)}`}><i />{d.path} <span className="hint">{d.state === "ok" ? `${Math.round((d.used / d.total) * 100)}%` : d.state === "healing" ? "filling" : "no answer"}</span></span>)}</div></td></tr>
        ))}</tbody></table>
      </Section>
      <Section title="Maintenance">
        {did && <p className="s3-words" role="status">{did}</p>}
        <div className="s3-care"><button className="db-button" disabled={off || !!busy} onClick={() => void heal()}>{busy === "heal" ? "Looking…" : "Look for Damage"}</button><span className="hint">Reads files and repairs damaged ones from the other drives.</span>
          <button className="db-button" onClick={() => void save()}>Export…</button><span className="hint">Users, groups, keys and permissions, to move them to another server. Not the files.</span>
          <button className="db-button" disabled={off} onClick={() => void load()}>Import…</button><span className="hint">Reads what Export saved.</span>
          {i.server === "minio" && <><button className="db-button" disabled={off || !!busy} onClick={() => void restart()}>{busy === "restart" ? "Restarting…" : "Restart…"}</button><span className="hint">Some settings need it.</span></>}</div>
      </Section>
    </div>
  );
}
const Section = ({ title, scope, children }: { title: string; scope?: string; children: ReactNode }) => <section><h4>{title}{scope && <span className="hint">{scope}</span>}</h4>{children}</section>;

/** Every user and key that may do something in a bucket. */
export function WhoGetsIn({ c, bucket, open }: { c: Connection; bucket: string; open: boolean }) {
  const { value: all, error } = useAccess(c);
  if (error) return <div className="db-error">{error}</div>;
  if (!all) return <p className="hint">Reading…</p>;
  const who = [
    ...all.users.filter((u) => u.on).map((u) => ({ id: u.name, name: u.name, what: "User", g: rightsIn(policiesOf(all, u).map((p) => p.text), bucket) })),
    ...all.keys.filter((k) => k.on).map((k) => ({ id: k.id, name: k.name || k.id, what: "Key", g: rightsIn(policiesOfKey(all, k).map((p) => p.text), bucket, limitsOfKey(all, k)) })),
  ].filter(({ g }) => g.length);
  return (
    <div>
      {open && <p className="s3-who"><b>Anyone</b> <span className="hint">without a key</span><span>Can download files.</span></p>}
      {who.map((w) => <p key={w.what + w.id} className="s3-who"><b>{w.name}</b> <span className="hint">{w.what}</span>{w.g.map((g) => <span key={g.folder}>Can {verbs(g)}{g.folder && `${verbs(g).includes(", but") ? "," : ""} in ${g.folder}`}.</span>)}</p>)}
      <p className="s3-who"><b>The admin</b><span>Can do everything.</span></p>
    </div>
  );
}

const GB = 1e9;
function Buckets({ c, narrow, onGive, onBucket, onNew, onDelete }: Props & { onBucket: (bucket: string) => void; onNew: () => void; onDelete: (bucket: string) => void }) {
  const { value, error } = useS3(c.id, () => admin.uses(c.id), ["uses"]);
  const [at, setAt] = useState(""), [limit, setLimit] = useState(false);
  const off = !!lockOf(c);
  if (error) return <div className="db-error">{error}</div>;
  if (!value) return <div className="db-note">Reading…</div>;
  const b = value.find((b) => b.name === at);
  const side = b && (
    <>
      <h4>{b.name}</h4>
      <p className="hint">{many(b.files, "file")}, {size(b.size)}.{b.public ? " Anyone can read its files." : ""}</p>
      <div className="s3-acts">
        <button className="db-button" onClick={() => onBucket(b.name)}>Open</button>
        <button className="db-button" disabled={off} onClick={() => onGive("app", b.name)}>Give Access…</button>
        <button className="db-button" disabled={off} onClick={() => setLimit(true)}>Limit…</button>
        <button className="db-button" disabled={off} onClick={() => onDelete(b.name)}>Delete…</button>
      </div>
      <h5>Who gets in</h5>
      <WhoGetsIn c={c} bucket={b.name} open={b.public} />
    </>
  );
  return (
    <>
      <Sides narrow={narrow} side={side} onBack={() => setAt("")}>
        <Head title="Buckets" about="Each one is a separate place for files, with its own access and its own limit."><button className="db-button main" disabled={off} onClick={onNew}>New Bucket…</button></Head>
        <table className="s3-table"><thead><tr><th>Name</th><th>Size</th><th>Files</th></tr></thead><tbody>
          {[...value].sort((a, b) => b.size - a.size).map((o) => (
            <Tr key={o.name} on={o === b} onClick={() => setAt(o.name)}>
              <td><b>{o.name}</b> {o.public && <span className="s3-class s3-open">Public</span>}{o.versions && <span className="s3-class">Old versions</span>}</td>
              <td>{size(o.size)}{o.quota !== null && <><span className="hint"> of {size(o.quota)}</span><progress className={o.size > o.quota * 0.9 ? "s3-room full" : "s3-room"} max={o.quota} value={o.size} aria-label={`Space in ${o.name}`} /></>}</td>
              <td>{o.files.toLocaleString("en-US")}</td>
            </Tr>
          ))}
        </tbody></table>
      </Sides>
      {limit && b && <Limit c={c} b={b} onClose={() => setLimit(false)} />}
    </>
  );
}

function Limit({ c, b, onClose }: { c: Connection; b: BucketUse; onClose: () => void }) {
  const [text, setText] = useState(b.quota === null ? "" : String(b.quota / GB)), [error, setError] = useState("");
  const start = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(text);
    if (text && !(n > 0)) return setError("Type a number over 0, or leave it empty for no limit.");
    admin.setQuota(c.id, b.name, text ? Math.round(n * GB) : null).then(() => (changed(c.id), onClose()), (e) => setError(said(failure(e))));
  };
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog krv-dialog" onKeyDown={(e) => e.key === "Escape" && onClose()} onSubmit={start}>
        <strong>Limit of {b.name}</strong>
        <label>Gigabytes <input autoFocus type="number" min={0} step="any" value={text} placeholder="No limit" onChange={(e) => (setText(e.target.value), setError(""))} /></label>
        <span className="hint">{text && Number(text) * GB < b.size ? `It has ${size(b.size)} already, so nothing can be uploaded until files are deleted.` : "When it is full, uploads fail. Files that are there stay."}</span>
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="buttons"><button type="button" onClick={onClose}>Cancel</button><button className="primary">Save</button></div>
      </form>
    </div>,
    document.body,
  );
}
