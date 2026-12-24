/** Asks what Brisa needs to know of a Deno KV database when it is added: where it is, which file of the project opens it, and its settings. All of it is answered already with what was found. */
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { useSettings } from "@brisa/parts/settings/store";
import { failure, said } from "@brisa/parts/database/format";
import { Choice } from "../krv/Options";
import { Line, Part, Text } from "@brisa/parts/database/Parts";
import { fail } from "../krv/use";
import { kvReady, kvSetup, newIn, type KvOptions, type KvSetup } from "./api";
import { openFileOf } from "./Remote";

type Props = {
  /** A database, or the one of `newIn`. */
  id: string;
  root: string;
  /** Another one was opened instead. */
  onChoose: (id: string) => void;
  onDone: (id: string) => void;
  onCancel: () => void;
};
const OTHER = "\0other";

export function Setup({ id, root, onChoose, onDone, onCancel }: Props) {
  const fresh = id === newIn(root);
  const { values } = useSettings();
  const [app, setApp] = useState<string>();
  const [options, setOptions] = useState<Partial<KvOptions>>({});
  const [file, setFile] = useState<string>();
  const [found, setFound] = useState<KvSetup>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);
  useEffect(() => {
    const mine = ++turn.current;
    void kvSetup(id, app).then((value) => mine === turn.current && (setFound(value), setError("")), (e) => mine === turn.current && setError(said(failure(e))));
  }, [app]);
  if (!found) return <div className="kp"><div className={error ? "db-error" : "db-note"}>{error || "Looking at the project…"}</div>{error && <div className="kp-page"><button className="db-button" onClick={onCancel}>Close</button></div>}</div>;

  const o = { ...found.options, ...options }, set = (part: Partial<KvOptions>) => setOptions((all) => ({ ...all, ...part }));
  const at = file ?? found.free;
  const pick = async (to: string) => {
    if (to !== OTHER) return setApp(to);
    const path = await open({ multiple: false, defaultPath: root, title: "A file of the project" });
    if (!path) return;
    const inside = String(path).replaceAll("\\", "/"), home = `${root.replaceAll("\\", "/")}/`;
    if (!inside.startsWith(home)) return fail({ kind: "message", message: "Choose one inside the project." });
    setApp(inside.slice(home.length));
  };
  const start = async () => {
    setBusy(true);
    setError("");
    try {
      onDone(await kvReady(id, { app, options, ...(fresh && { create: at }) }));
    } catch (e) {
      setError(said(failure(e)));
      setBusy(false);
    }
  };
  return (
    <div className="kp">
      <form className="kp-page ko ks" onSubmit={(e) => { e.preventDefault(); void start(); }}>
        <h3>{fresh ? "New database" : `Set up ${found.database}`}</h3>
        <p className="hint">{found.error ? <span className="ks-bad">{found.error}</span> : fresh ? "It is empty until your app or you add something." : `${found.entries === null ? "" : `It has ${found.entries} ${found.entries === 1 ? "entry" : "entries"}. `}Settings has all of this later.`}</p>
        <Part title="Database" scope="Only on this computer">
          {fresh && (
            <Line label="File" hint="Inside the project. Git ignores it.">
              <input aria-label="File" autoFocus required value={at} spellCheck={false} onChange={(e) => setFile(e.target.value)} />
              <button type="button" className="db-button" onClick={() => void openFileOf(root, onChoose)}>Open One Instead…</button>
            </Line>
          )}
          <Line label="Name" hint="In the list, in place of its file."><input aria-label="Name" value={o.name} placeholder={fresh ? at : found.database} spellCheck={false} onChange={(e) => set({ name: e.target.value })} /></Line>
        </Part>
        <Part title="Code" scope="Shared with the project, in brisa.json">
          <Line label="Opened by" hint={`${found.there ? `The file with Deno.openKv. It opens ${found.main ? "this database" : found.suggested || "the one that Deno keeps for the project"}.` : "There is no Deno.openKv there yet. Use in the App writes it."} Calls are kept next to it.`}>
            {found.found.length
              ? <select aria-label="Opened by" value={found.app} onChange={(e) => void pick(e.target.value)}>{[...new Set([...found.found, found.app])].map((p) => <option key={p}>{p}</option>)}<option value={OTHER}>Another One…</option></select>
              : <Text label="Opened by" value={found.app} onDone={(to) => to && setApp(to)} />}
          </Line>
        </Part>
        <Part title="Settings" scope="Only on this computer">
          {!fresh && <Line label="Read only" hint="Nothing in Brisa changes it. Good for production."><input type="checkbox" aria-label="Read only" checked={o.readOnly} onChange={(e) => set({ readOnly: e.target.checked })} /></Line>}
          {!found.remote && (
            <>
              <Choice label="Ask before a call writes" hint="Off runs it at once." value={o.confirm} general={values["database.kv.confirmWrites"]} onChange={(confirm) => set({ confirm })} />
              <Choice label="Back up once a day" hint="If it changed since the last one." value={o.daily} general={values["database.kv.dailyBackup"]} onChange={(daily) => set({ daily })} />
            </>
          )}
        </Part>
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="db-buttons ks-end">
          <button className="db-button main" disabled={busy || (fresh && !at.trim())}>{busy ? "Working…" : fresh ? "Create" : "Done"}</button>
          <button type="button" className="db-button" disabled={busy} onClick={onCancel}>{fresh ? "Cancel" : "Not Now"}</button>
        </div>
      </form>
    </div>
  );
}
