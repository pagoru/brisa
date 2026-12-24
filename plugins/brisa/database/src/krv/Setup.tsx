/** Asks what Brisa needs to know of a database when it is added: whether it is new, where the project has its code, and its settings. All of it is answered already with what was found. */
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { useSettings } from "@brisa/parts/settings/store";
import { failure, said } from "@brisa/parts/database/format";
import { isRemote, krvReady, krvSetup, newIn, type KrvOptions, type KrvPaths, type KrvSetup } from "./api";
import { openFileOf } from "./Databases";
import { Choice } from "./Options";
import { Line, Part, Text } from "@brisa/parts/database/Parts";
import { fail } from "./use";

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
const count = (n: number, what: string) => `${n || "No"} ${what}${n === 1 ? "" : "s"}`;

export function Setup({ id, root, onChoose, onDone, onCancel }: Props) {
  const fresh = id === newIn(root), remote = isRemote(id);
  const { values } = useSettings();
  const [paths, setPaths] = useState<Partial<KrvPaths>>({});
  const [options, setOptions] = useState<Partial<KrvOptions>>({});
  const [file, setFile] = useState<string>();
  const [found, setFound] = useState<KrvSetup>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);
  useEffect(() => {
    const mine = ++turn.current;
    void krvSetup(id, paths, options.environment).then((value) => mine === turn.current && (setFound(value), setError("")), (e) => mine === turn.current && setError(said(failure(e))));
  }, [paths, options.environment]);
  if (!found) return <div className="kp"><div className={error ? "db-error" : "db-note"}>{error || "Looking at the project…"}</div>{error && <div className="kp-page"><button className="db-button" onClick={onCancel}>Close</button></div>}</div>;

  const o = { ...found.options, ...options }, set = (part: Partial<KrvOptions>) => setOptions((all) => ({ ...all, ...part }));
  const at = file ?? (found.suggested || values["database.krv.file"]);
  /** From the ones in the project, or any other. */
  const pick = async (key: keyof KrvPaths, to: string) => {
    if (to !== OTHER) return setPaths((all) => ({ ...all, [key]: to }));
    const path = await open({ multiple: false, directory: key === "migrations", defaultPath: root, title: key === "migrations" ? "The folder with the migrations" : "A file of the project" });
    if (!path) return;
    const inside = String(path).replaceAll("\\", "/"), home = `${root.replaceAll("\\", "/")}/`;
    if (!inside.startsWith(home)) return fail({ kind: "message", message: "Choose one inside the project." });
    setPaths((all) => ({ ...all, [key]: inside.slice(home.length) }));
  };
  const where = (label: string, key: keyof KrvPaths, hint: React.ReactNode) => {
    const all = [...new Set([...found.found[key], found.paths[key]])];
    return (
      <Line label={label} hint={hint}>
        {found.found[key].length
          ? <select aria-label={label} value={found.paths[key]} onChange={(e) => void pick(key, e.target.value)}>{all.map((p) => <option key={p}>{p}</option>)}<option value={OTHER}>Another One…</option></select>
          : <Text label={label} value={found.paths[key]} onDone={(to) => to && setPaths((now) => ({ ...now, [key]: to.replace(/\/+$/, "") }))} />}
      </Line>
    );
  };
  const start = async () => {
    setBusy(true);
    setError("");
    try {
      onDone(await krvReady(id, { paths, options: { ...options }, ...(fresh && { create: at }) }));
    } catch (e) {
      setError(said(failure(e)));
      setBusy(false);
    }
  };
  const { environments, fits } = found, loose = !!fits?.loose;
  return (
    <div className="kp">
      <form className="kp-page ko ks" onSubmit={(e) => { e.preventDefault(); void start(); }}>
        <h3>{fresh ? "New database" : `Set up ${found.database}`}</h3>
        <p className="hint">{fresh ? "It is made with the tables and migrations below." : loose ? "It has other tables than this project. They are worked out from its rows, which can only be read." : "Filled in with what was found in the project. Settings has all of this later."}</p>
        <Part title="Database" scope="Only on this computer">
          {fresh && (
            <Line label="File" hint="Inside the project. Git ignores it.">
              <input aria-label="File" autoFocus required value={at} spellCheck={false} onChange={(e) => setFile(e.target.value)} />
              <button type="button" className="db-button" onClick={() => void openFileOf(root, onChoose)}>Open One Instead…</button>
            </Line>
          )}
          <Line label="Name" hint="In the list, in place of its file."><input aria-label="Name" value={o.name} placeholder={fresh ? at : found.database} spellCheck={false} onChange={(e) => set({ name: e.target.value })} /></Line>
        </Part>
        {!loose && (
          <Part title="Code" scope="Shared with the project, in brisa.json">
            {where("Tables", "tables", found.error
              ? <span className="ks-bad">{found.error}</span>
              : found.there ? `The file with defineKRV. ${count(found.tables.length, "table")}${found.tables.length ? `: ${found.tables.slice(0, 6).join(", ")}${found.tables.length > 6 ? "…" : ""}` : ""}` : "Not there yet. Your first table makes it.")}
            {where("Opened by", "app", "The file with openKRV, which your app imports. Calls are kept next to it.")}
            {environments.all.length > 0 && (
              <Line label="Environment" hint="The project has a list of migrations for each.">
                <select aria-label="Environment" value={environments.now} onChange={(e) => set({ environment: e.target.value })}>
                  {!environments.now && <option value="">Choose one</option>}
                  {environments.all.map((name) => <option key={name}>{name}</option>)}
                </select>
              </Line>
            )}
            {found.listed
              ? <Line label="Migrations" hint={`${count(found.migrations, "migration")}, from the list of the app.${fits?.pending ? ` ${fits.pending} to run here.` : ""}`}><code>{found.paths.migrations}</code></Line>
              : where("Migrations", "migrations", `The folder with a file for each one. ${count(found.migrations, "migration")}.${fits?.pending ? ` ${fits.pending} to run here.` : ""}`)}
          </Part>
        )}
        <Part title="Settings" scope="Only on this computer">
          <Line label="Key and pepper" hint={fresh ? "For encrypted fields and passwords." : "They open encrypted fields and check passwords."}>
            <select aria-label="Key and pepper" value={o.secrets} onChange={(e) => set({ secrets: e.target.value as KrvOptions["secrets"] })}>
              {!remote && <option value="file">{fresh ? "Made for it, in a file next to it" : `From ${found.database}.secrets`}</option>}
              <option value="env">From variables of .env</option>
              {!fresh && <option value="typed">Typed{remote ? "" : ", asked next"}</option>}
            </select>
          </Line>
          {o.secrets === "env" && (
            <Line label="Variables">
              <input aria-label="Variable of the key" value={o.keyName} spellCheck={false} onChange={(e) => set({ keyName: e.target.value })} />
              <input aria-label="Variable of the pepper" value={o.pepperName} spellCheck={false} onChange={(e) => set({ pepperName: e.target.value })} />
            </Line>
          )}
          {!fresh && <Line label="Read only" hint="Nothing in Brisa changes it. Good for production."><input type="checkbox" aria-label="Read only" checked={o.readOnly} onChange={(e) => set({ readOnly: e.target.checked })} /></Line>}
          {!remote && !loose && (
            <>
              <Choice label="Ask before a call changes rows" hint="Off runs it at once." value={o.confirm} general={values["database.krv.confirmWrites"]} onChange={(confirm) => set({ confirm })} />
              <Choice label="Back up before a migration" hint="It is what Undo goes back to." value={o.before} general={values["database.krv.backupBeforeMigration"]} onChange={(before) => set({ before })} />
              <Choice label="Back up once a day" hint="If it changed since the last one." value={o.daily} general={values["database.krv.dailyBackup"]} onChange={(daily) => set({ daily })} />
            </>
          )}
        </Part>
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="db-buttons ks-end">
          <button className="db-button main" disabled={busy || (fresh && (!at.trim() || !!found.error))}>{busy ? "Working…" : fresh ? "Create" : "Done"}</button>
          <button type="button" className="db-button" disabled={busy} onClick={onCancel}>{fresh ? "Cancel" : "Not Now"}</button>
        </div>
      </form>
    </div>
  );
}
