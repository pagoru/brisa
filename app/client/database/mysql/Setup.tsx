/** Asks what Brisa needs to know of a database when it is added: where it is, whether its tables are new, where the project has its code, and its settings. All of it is answered already with what was found. */
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState, type ReactNode } from "react";
import { useSettings } from "../../settings/store";
import { failure, said } from "../format";
import { Choice, Line, Part, Text } from "../krv/Options";
import { myGuess, mySetup, type Env, type MyPaths, type MySetup } from "./api";
import { ENVS, fail } from "./use";

type Props = { id: string; root: string; onDone: (id: string) => void; onCancel: () => void };
const OTHER = "\0other";
const count = (n: number, what: string) => `${n || "No"} ${what}${n === 1 ? "" : "s"}`;

export function Setup({ id, root, onDone, onCancel }: Props) {
  const { values } = useSettings();
  const [s, setS] = useState<MySetup>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => void myGuess(id).then(setS, (e) => setError(said(failure(e)))), [id]);
  if (!s) return <div className="kp"><div className={error ? "db-error" : "db-note"}>{error || "Asking the server…"}</div>{error && <div className="kp-page"><button className="db-button" onClick={onCancel}>Close</button></div>}</div>;

  const set = (part: Partial<MySetup>) => setS({ ...s, ...part });
  const here = s.databases.find((d) => d.name === s.database), empty = s.create || !here?.tables, runs = s.migrationsIn;
  const pickEnv = (env: Env) => set({ env, readOnly: env === "production", before: env === "production" ? "off" : "", daily: env === "production" ? "off" : "", use: env === "local" && s.way !== "direct" });
  const pickDatabase = (name: string) => set(name ? { database: name, create: false, way: runs || !s.databases.find((d) => d.name === name)?.tables ? "migrations" : "adopt" } : { database: "", create: true, way: "migrations" });
  /** From the ones in the project, or any other. */
  const pick = async (key: keyof MyPaths, to: string) => {
    if (to !== OTHER) return set({ [key]: to });
    const path = await open({ multiple: false, directory: key === "migrations", defaultPath: root, title: key === "migrations" ? "The folder with the migrations" : "A file of the project" });
    if (!path) return;
    const inside = String(path).replaceAll("\\", "/"), home = `${root.replaceAll("\\", "/")}/`;
    if (!inside.startsWith(home)) return fail({ kind: "message", message: "Choose one inside the project." });
    set({ [key]: inside.slice(home.length) });
  };
  const where = (label: string, key: keyof MyPaths, hint: ReactNode) => (
    <Line label={label} hint={hint}>
      {s.found[key].length
        ? <select aria-label={label} value={s[key]} onChange={(e) => void pick(key, e.target.value)}>{[...new Set([...s.found[key], s[key]])].map((p) => <option key={p}>{p}</option>)}<option value={OTHER}>Another One…</option></select>
        : <Text label={label} value={s[key]} onDone={(to) => to && set({ [key]: to.replace(/\/+$/, "") })} />}
    </Line>
  );
  const start = async () => {
    setBusy(true);
    setError("");
    try {
      await mySetup(id, s);
      onDone(id);
    } catch (e) {
      setError(said(failure(e)));
      setBusy(false);
    }
  };
  const way = (is: MySetup["way"], title: string, about: string) => (
    <label className="my-choice"><input type="radio" name="way" checked={s.way === is} onChange={() => set({ way: is, ...(is === "direct" && { use: false }) })} /><span>{title}<span className="hint">{about}</span></span></label>
  );
  return (
    <div className="kp">
      <form className="kp-page ko ks" onSubmit={(e) => { e.preventDefault(); void start(); }}>
        <h3>Set up {s.server}</h3>
        <p className="hint">Connected to {s.version} on {s.host}. Filled in with what was found there and in the project. Settings has all of this later.</p>
        <Part title="Database" scope="Only on this computer">
          <Line label="Where it is" hint={ENVS[s.env].about}>
            <span className="my-pick" role="radiogroup" aria-label="Where it is">
              {(Object.keys(ENVS) as Env[]).map((env) => <button key={env} type="button" role="radio" aria-checked={s.env === env} onClick={() => pickEnv(env)}>{ENVS[env].name}</button>)}
            </span>
          </Line>
          <Line label="Database" hint={s.create ? "Brisa creates it now, for text of any language (utf8mb4)." : s.again ? "The menu beside its name opens the others of the server." : undefined}>
            {s.again ? <code>{s.database}</code> : (
              <select aria-label="Database" value={s.create ? "" : s.database} onChange={(e) => pickDatabase(e.target.value)}>
                {s.databases.map((d) => <option key={d.name} value={d.name}>{d.name}, {d.tables ? count(d.tables, "table") : "empty"}</option>)}
                <option value="">A New One…</option>
              </select>
            )}
            {s.create && <input aria-label="Name of the new database" required autoFocus pattern="[A-Za-z0-9_]+" title="Letters, numbers and _" spellCheck={false} placeholder="Its name" value={s.database} onChange={(e) => set({ database: e.target.value })} />}
          </Line>
          <Line label="Name" hint="In the list, in place of the connection's."><input aria-label="Name" value={s.name} placeholder={s.server} spellCheck={false} onChange={(e) => set({ name: e.target.value })} /></Line>
        </Part>
        <Part title="Tables">
          {way("migrations", runs ? "Follow the project's migrations" : "Start with migrations", !runs ? "Each change of the tables is a .sql file in the project, so other computers and servers get it too." : empty ? `They make its tables: ${runs} to run.` : "Brisa shows which ones it is missing, and runs them when you say so.")}
          {!runs && !empty && way("adopt", `Keep its ${count(here!.tables, "table")}, and go on with migrations`, "The tables as they are now become the first migration. Nothing in the database changes.")}
          {!empty && way("direct", "Change the tables directly", "For a database that another project takes care of. No files are written.")}
        </Part>
        {s.way !== "direct" && (
          <Part title="Code" scope="Shared with the project, in brisa.json">
            {where("Migrations", "migrations", `The folder with a .sql file for each one. ${count(runs, "migration")}.`)}
            {where("Opened by", "app", "The file that your app imports. It connects and runs the migrations. Queries and backups are kept next to it.")}
            <Line label="The app" hint="Writes DATABASE_URL to .env, which git ignores. Without it, the app stays with the one it has.">
              <label className="db-check"><input type="checkbox" checked={s.use} onChange={(e) => set({ use: e.target.checked })} /> Uses this database on this computer</label>
            </Line>
          </Part>
        )}
        <Part title="Settings" scope="Only on this computer">
          <Line label="Read only" hint="Nothing in Brisa changes it. Good for production."><input type="checkbox" aria-label="Read only" checked={s.readOnly} onChange={(e) => set({ readOnly: e.target.checked })} /></Line>
          {s.env === "production"
            ? <Line label="Ask before a query changes it"><span>Always, with its name</span></Line>
            : <Choice label="Ask before a query changes it" hint="Off runs it at once." value={s.confirm} general={values["database.mysql.confirmWrites"]} onChange={(confirm) => set({ confirm })} />}
          <Choice label="Back up before a migration" hint="It is what Undo goes back to." value={s.before} general={values["database.mysql.backupBeforeMigration"]} onChange={(before) => set({ before })} />
          <Choice label="Back up once a day" hint="If it changed since the last one. Backups stay on this computer." value={s.daily} general={values["database.mysql.dailyBackup"]} onChange={(daily) => set({ daily })} />
        </Part>
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="db-buttons ks-end">
          <button className="db-button main" disabled={busy}>{busy ? "Working…" : s.create ? "Create" : "Done"}</button>
          <button type="button" className="db-button" disabled={busy} onClick={onCancel}>Not Now</button>
        </div>
      </form>
    </div>
  );
}
