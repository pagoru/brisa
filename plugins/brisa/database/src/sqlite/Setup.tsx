/** Asks what Brisa needs to know of a database when it is added: whether it is new, where the project has its code, and its settings. All of it is answered already with what was found. */
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSettings } from "@brisa/parts/settings/store";
import { failure, said } from "@brisa/parts/database/format";
import { Choice } from "../krv/Options";
import { Line, Part, Text } from "@brisa/parts/database/Parts";
import { liteReady, liteSetup, newIn, type LiteOptions, type LitePaths, type LiteSetup } from "./api";
import { openFileOf } from "./Databases";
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
const names = (all: string[]) => (all.length ? `: ${all.slice(0, 6).join(", ")}${all.length > 6 ? "…" : ""}` : "");

export function Setup({ id, root, onChoose, onDone, onCancel }: Props) {
  const fresh = id === newIn(root);
  const { values } = useSettings();
  const [paths, setPaths] = useState<Partial<LitePaths>>({});
  const [options, setOptions] = useState<Partial<LiteOptions>>({});
  const [file, setFile] = useState<string>();
  const [found, setFound] = useState<LiteSetup>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);
  useEffect(() => {
    const mine = ++turn.current;
    void liteSetup(id, paths).then((value) => mine === turn.current && (setFound(value), setError("")), (e) => mine === turn.current && setError(said(failure(e))));
  }, [paths]);
  if (!found) return <div className="kp"><div className={error ? "db-error" : "db-note"}>{error || "Looking at the project…"}</div>{error && <div className="kp-page"><button className="db-button" onClick={onCancel}>Close</button></div>}</div>;

  const o = { ...found.options, ...options }, set = (part: Partial<LiteOptions>) => setOptions((all) => ({ ...all, ...part }));
  const at = file ?? (found.suggested || values["database.sqlite.file"]);
  /** From the ones in the project, or any other. */
  const pick = async (key: keyof LitePaths, to: string) => {
    if (to !== OTHER) return setPaths((all) => ({ ...all, [key]: to }));
    const path = await open({ multiple: false, directory: key === "migrations", defaultPath: root, title: key === "migrations" ? "The folder with the migrations" : "A file of the project" });
    if (!path) return;
    const inside = String(path).replaceAll("\\", "/"), home = `${root.replaceAll("\\", "/")}/`;
    if (!inside.startsWith(home)) return fail({ kind: "message", message: "Choose one inside the project." });
    setPaths((all) => ({ ...all, [key]: inside.slice(home.length) }));
  };
  const where = (label: string, key: keyof LitePaths, hint: ReactNode) => {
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
      onDone(await liteReady(id, { paths, options, ...(fresh && { create: at }) }));
    } catch (e) {
      setError(said(failure(e)));
      setBusy(false);
    }
  };
  const { fits } = found;
  return (
    <div className="kp">
      <form className="kp-page ko ks" onSubmit={(e) => { e.preventDefault(); void start(); }}>
        <h3>{fresh ? "New database" : `Set up ${found.database}`}</h3>
        <p className="hint">{fresh ? "It is made with the migrations below." : fits?.loose ? `It has tables that no migration of this project made${names(fits.tables)}. ${found.migrations ? "The project's migrations do not run on it." : "You can turn them into the first migration later."}` : "Filled in with what was found in the project. Settings has all of this later."}</p>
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
          {where("Migrations", "migrations", found.error
            ? <span className="ks-bad">{found.error}</span>
            : `The folder with a .sql file for each one. ${count(found.migrations, "migration")}${found.migrations ? `, which make ${count(found.tables.length, "table").toLowerCase()}${names(found.tables)}` : ""}.${fits && !fits.loose && fits.pending ? ` ${fits.pending} to run here.` : ""}`)}
          {where("Opened by", "app", found.there ? found.runs ? "The file that your app imports. It runs the migrations. Queries are kept next to it." : "The file that your app imports. Queries are kept next to it. It does not seem to run the migrations of this folder, so run them here or in your app." : "Not there yet. A project in TypeScript or JavaScript gets it with its first change of the tables: it opens the database and runs the migrations.")}
        </Part>
        <Part title="Settings" scope="Only on this computer">
          {!fresh && <Line label="Read only" hint="Nothing in Brisa changes it. Good for production."><input type="checkbox" aria-label="Read only" checked={o.readOnly} onChange={(e) => set({ readOnly: e.target.checked })} /></Line>}
          <Choice label="Ask before a query changes it" hint="Off runs it at once." value={o.confirm} general={values["database.sqlite.confirmWrites"]} onChange={(confirm) => set({ confirm })} />
          <Choice label="Back up before a migration" hint="It is what Undo goes back to." value={o.before} general={values["database.sqlite.backupBeforeMigration"]} onChange={(before) => set({ before })} />
          <Choice label="Back up once a day" hint="If it changed since the last one." value={o.daily} general={values["database.sqlite.dailyBackup"]} onChange={(daily) => set({ daily })} />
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
