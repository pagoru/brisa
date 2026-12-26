/** The settings of a connection: what was found in the project fills it in, and testing it shows its buckets. */
import { useEffect, useState } from "react";
import { failure, said } from "@brisa/parts/database/format";
import { useNoKeychain } from "@brisa/parts/database/Keep";
import { Line, Part } from "@brisa/parts/database/Parts";
import { icons } from "@brisa/parts/icons";
import { showSettings } from "@brisa/parts/project";
import { setting } from "@brisa/parts/settings/store";
import { useSync } from "@brisa/parts/sync/store";
import { save, test, type Connection, type Keep, type Kind, type Stage } from "./api";
import { many } from "./format";
import { everywhere, isLocal, KINDS, STAGES } from "./kinds";

const KEEPS: Record<Keep, { label: string; about: string }> = {
  keychain: { label: "System keychain", about: "On this computer. Others ask for the keys once." },
  synced: { label: "Encrypted, on all my computers", about: "Encrypted with a password that you choose. Type the same one in Brisa on another computer, and it works there too." },
  file: { label: "Encrypted file", about: "On this computer, in Brisa’s own file. Its master password is asked for once each time you run Brisa." },
  none: { label: "Don’t save", about: "They are forgotten when Brisa closes." },
};

const nameOfFolder = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

type Props = { root: string; old: Connection; fresh: boolean; /** Its keys are not on this computer. */ missing?: boolean; onCancel: () => void; onDone: (id: string, bucket?: string) => void };

export function Setup({ root, old, fresh, missing, onCancel, onDone }: Props) {
  // Storage on this computer is of the project. Any other is set up once.
  const [c, setC] = useState(() => fresh && old.found && old.signIn === "env" && !isLocal(old.endpoint) ? everywhere(old) : old);
  const [typed, setTyped] = useState({ key: "", secret: "" });
  const [answer, setAnswer] = useState<{ buckets?: string[]; error?: string }>();
  const [busy, setBusy] = useState<"test" | "save">();
  const [only, setOnly] = useState(c.buckets.length > 0);
  const noKeychain = useNoKeychain(), syncs = useSync().enabled;
  const kind = KINDS[c.kind], pattern = kind.endpoint.split("{}");
  const set = (part: Partial<Connection>) => (setC((now) => ({ ...now, ...part })), setAnswer(undefined));
  /** The account or the region, out of the address. */
  const part = kind.endpoint && c.endpoint.startsWith(pattern[0]) ? c.endpoint.slice(pattern[0].length, -pattern[1].length) : "";
  const choose = (next: Kind) => {
    const to = KINDS[next], region = to.regions[0];
    set({ kind: next, region, endpoint: next === "r2" ? to.endpoint.replace("{}", "") : to.endpoint.replace("{}", region), pathStyle: next === "other", signIn: next !== "aws" && c.signIn === "profile" ? "typed" : c.signIn });
  };
  const region = (r: string) => set({ region: r, ...((c.kind === "spaces" || c.kind === "b2") && { endpoint: kind.endpoint.replace("{}", r) }) });
  const wanted: Keep = c.keep === "synced" && c.where !== "all" ? "keychain" : c.keep, keep: Keep = noKeychain && wanted === "keychain" ? "none" : wanted;
  /** Brisa keeps them itself, not a file of the project or of AWS. */
  const own = c.signIn === "typed" || (c.signIn === "env" && c.where === "all");
  /** It is from another project, so this one has no say in who sees it. */
  const guest = !!c.folder && c.folder !== root;
  const ready = { ...c, buckets: only ? c.buckets : [], name: c.name.trim() || kind.name, keep };
  const keys = c.signIn === "typed" && typed.key ? typed : undefined;
  const run = async (what: "test" | "save") => {
    setBusy(what);
    try {
      const buckets = await test(root, ready, keys);
      setAnswer({ buckets });
      if (what === "save") return onDone(await save(root, ready, keys), buckets[0]);
    } catch (e) {
      setAnswer({ error: said(failure(e)) });
    }
    setBusy(undefined);
  };
  // What was found is tried at once: often there is nothing left to answer.
  useEffect(() => { if (fresh && old.found && old.signIn !== "typed") void run("test"); }, []);
  const local = isLocal(c.endpoint);
  return (
    <div className="kp">
      <form className="kp-page ko ks" onSubmit={(e) => { e.preventDefault(); void run("save"); }}>
        <h3>{fresh ? (old.found ? `Set up ${old.name}` : "New connection") : `Settings of ${old.name}`}</h3>
        <p className="hint">{fresh && old.found ? `Filled in with what was found: ${old.found}.` : fresh ? "Works with Amazon S3 and everything that speaks its language." : missing ? "Its keys are not on this computer. Type them once." : "They are of this connection. The bucket’s own are in its Bucket tab."}</p>
        <Part title="Storage">
          <Line label="Service">
            <div className="s3-kinds" role="radiogroup" aria-label="Service">{(Object.keys(KINDS) as Kind[]).map((k) => <button key={k} type="button" role="radio" aria-checked={c.kind === k} onClick={() => k !== c.kind && choose(k)}>{KINDS[k].name}</button>)}</div>
          </Line>
          {c.kind === "r2" && <Line label="Account" hint="Its ID, in Cloudflare’s dashboard, under R2."><input aria-label="Account" required value={part} spellCheck={false} placeholder="32 letters and numbers" onChange={(e) => set({ endpoint: kind.endpoint.replace("{}", e.target.value.trim().replace(/^https?:\/\//, "").split(".")[0]) })} /></Line>}
          {c.kind === "other" && <Line label="Address" hint="Such as SeaweedFS, Garage, RustFS or MinIO."><input aria-label="Address" required type="url" value={c.endpoint} spellCheck={false} placeholder="http://localhost:9000" onBlur={(e) => { const at = e.target.value.trim(); if (at && !at.includes("://")) set({ endpoint: `${isLocal(`http://${at}`) ? "http" : "https"}://${at}` }); }} onChange={(e) => set({ endpoint: e.target.value.trim(), ...(isLocal(e.target.value) && { stage: "local" as const, ...(fresh && { keep: "keychain" as const }) }) })} /></Line>}
          {kind.regions.length > 1 && <Line label="Region"><select aria-label="Region" value={c.region} onChange={(e) => region(e.target.value)}>{[...new Set([...kind.regions, c.region])].map((r) => <option key={r}>{r}</option>)}</select></Line>}
          {c.kind === "other" && <Line label="Region" hint="As the server calls it. Many take any."><input aria-label="Region" value={c.region} spellCheck={false} placeholder="us-east-1" onChange={(e) => set({ region: e.target.value.trim() })} /></Line>}
          {c.kind === "other" && <Line label="Bucket in the path" hint="As in localhost:9000/bucket. Most servers of your own need it."><input type="checkbox" aria-label="Bucket in the path" checked={c.pathStyle} onChange={(e) => set({ pathStyle: e.target.checked })} /></Line>}
        </Part>
        <Part title="Keys" scope="Never in the project’s files">
          <Line label="From" hint={{ env: own ? "Copied from .env when you save, as other projects do not have that file. When they change there, change them here too." : "The ones that the app uses. Read each time, so a new key needs nothing here.", profile: "As the AWS command line does. It can sign in through your browser.", typed: "" }[c.signIn]}>
            <select aria-label="From" value={c.signIn} onChange={(e) => set({ signIn: e.target.value as Connection["signIn"], ...(c.where === "here" && { where: "all" as const, keep: "synced" as const }) })}>
              <option value="env">Variables of .env</option>
              {c.kind === "aws" && <option value="profile">A profile of AWS</option>}
              <option value="typed">Typed here</option>
            </select>
          </Line>
          {c.signIn === "env" && <Line label="Variables"><input aria-label="Variable of the key" value={c.keyName} spellCheck={false} onChange={(e) => set({ keyName: e.target.value })} /><input aria-label="Variable of the secret" value={c.secretName} spellCheck={false} onChange={(e) => set({ secretName: e.target.value })} /></Line>}
          {c.signIn === "profile" && <Line label="Profile" hint="From ~/.aws/config."><input aria-label="Profile" required value={c.profile} spellCheck={false} placeholder="default" onChange={(e) => set({ profile: e.target.value })} /></Line>}
          {c.signIn === "typed" && (
            <>
              <Line label="Access key" hint={c.kind === "other" ? "On MinIO and RustFS, the name and the password of the web page work here too. An admin’s can manage everything, also who gets in." : undefined}><input aria-label="Access key" required={fresh || !!missing} value={typed.key} autoComplete="off" spellCheck={false} placeholder={fresh || missing ? "" : "Unchanged"} onChange={(e) => (setTyped({ ...typed, key: e.target.value.trim() }), setAnswer(undefined))} /></Line>
              <Line label="Secret"><input aria-label="Secret" required={fresh || !!missing || !!typed.key} type="password" value={typed.secret} autoComplete="off" placeholder={fresh || missing ? "" : "Unchanged"} onChange={(e) => (setTyped({ ...typed, secret: e.target.value.trim() }), setAnswer(undefined))} /></Line>
            </>
          )}
          {own && (
            <Line label="Save them" hint={wanted === "keychain" && noKeychain ? noKeychain : KEEPS[keep].about}>
              <select aria-label="Save them" value={keep} onChange={(e) => set({ keep: e.target.value as Keep })}>{Object.entries(KEEPS).map(([k, { label }]) => <option key={k} value={k} disabled={(k === "keychain" && !!noKeychain) || (k === "synced" && c.where !== "all")}>{label}</option>)}</select>
              {keep === "synced" && !syncs && <button type="button" className="db-button" title="Settings sync is off, so they stay on this computer until it is on" onClick={() => showSettings("sync")}>Turn On Sync…</button>}
            </Line>
          )}
          <Line label="Buckets" hint="A key for one bucket often cannot list them all. Name it then.">
            <select aria-label="Buckets" value={only ? "only" : "all"} onChange={(e) => (setOnly(e.target.value === "only"), setAnswer(undefined))}><option value="all">All that the key sees</option><option value="only">Only these</option></select>
            {only && <input aria-label="Names of the buckets" required value={c.buckets.join(", ")} spellCheck={false} placeholder="my-shop-uploads" onChange={(e) => set({ buckets: e.target.value.split(/,\s*/) })} />}
          </Line>
        </Part>
        <Part title="In Brisa">
          <Line label="Name"><input aria-label="Name" value={c.name} placeholder={kind.name} spellCheck={false} onChange={(e) => setC({ ...c, name: e.target.value })} /></Line>
          <Line label="It is" hint={c.stage === "production" ? "Marked in red, and asks before anything goes there." : undefined}>
            <select aria-label="It is" value={c.stage} onChange={(e) => setC({ ...c, stage: e.target.value as Stage, readOnly: e.target.value === "production" || (c.readOnly && c.stage !== "production") })}>{Object.entries(STAGES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
          </Line>
          <Line label="Read only" hint="Nothing in Brisa changes it: no uploads, names, deletes or settings."><input type="checkbox" aria-label="Read only" checked={c.readOnly} onChange={(e) => setC({ ...c, readOnly: e.target.checked })} /></Line>
          <Line label="Shows in" hint={{ all: `Set it up once, and every project has it${syncs ? ", also on your other computers" : ". With settings sync on, your other computers have it too"}.`, here: `Its keys are read from the .env of ${c.folder ? nameOfFolder(c.folder) : "this project"}, so other computers do not have them.`, project: "Other projects do not see it.", team: `Puts its address in brisa.json, never the keys. ${c.signIn === "typed" ? "Others type their own." : "Others need the same variables or profile."}` }[c.where]}>
            <select aria-label="Shows in" value={c.where} onChange={(e) => setC(e.target.value === "all" && c.signIn === "env" ? everywhere(c) : { ...c, where: e.target.value as Connection["where"] })}>
              <option value="all">Every project, on all my computers</option>
              {c.signIn === "env" && !local && <option value="here">Every project on this computer</option>}
              <option value="project" disabled={guest}>Only this project</option>
              <option value="team" disabled={guest}>This project, for the whole team</option>
            </select>
          </Line>
          <Line label="Refresh every" hint={`Seconds. 0 is never.${local ? "" : " Each time is a request that may be billed."}`}><input aria-label="Refresh every" inputMode="numeric" value={c.refresh ?? ""} placeholder={local ? `${setting("s3.refresh")}, as in Settings` : "Never"} onChange={(e) => { const n = e.target.value.replace(/\D/g, ""); setC({ ...c, refresh: n ? Math.min(3600, Number(n)) : null }); }} /></Line>
        </Part>
        <p className="hint">What is the same for all of them is in <button type="button" className="krv-link kd-inline" onClick={() => showSettings("s3")}>Settings &gt; S3 buckets</button>.</p>
        <div className="ks-end">
          {answer?.error && <div className="db-error krv-error">{answer.error}</div>}
          {answer?.buckets && <div className="s3-works">{icons.check}<span>It works. {many(answer.buckets.length, "bucket")}{answer.buckets.length ? `: ${answer.buckets.slice(0, 4).join(", ")}${answer.buckets.length > 4 ? "…" : ""}` : ""}</span></div>}
          <div className="db-buttons">
            <button className="db-button main" disabled={!!busy}>{busy === "save" ? "Connecting…" : fresh ? "Connect" : "Save"}</button>
            <button type="button" className="db-button" disabled={!!busy} onClick={() => void run("test")}>{busy === "test" ? "Testing…" : "Test"}</button>
            <button type="button" className="db-button" onClick={onCancel}>Cancel</button>
          </div>
        </div>
      </form>
    </div>
  );
}
