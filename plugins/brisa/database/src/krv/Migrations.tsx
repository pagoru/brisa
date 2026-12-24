/** The migrations of a database: which ran and when, and which are missing. */
import { useState } from "react";
import { useProject } from "@brisa/parts/project";
import { useSettings } from "@brisa/parts/settings/store";
import { time, type KrvProject } from "./api";
import { fail, migrate, setEnvironment } from "./use";

export function Migrations({ id, project }: { id: string; project: KrvProject }) {
  const { openFile, root } = useProject();
  const { values } = useSettings();
  const [running, setRunning] = useState<string>();
  const [done, setDone] = useState("");
  const { environments, migrations: all, options, others } = project;
  const missing = all.filter((m) => m.at === null), none = !project.database, changedOnly = !missing.length && project.changed.length > 0;
  const locked = none || options.readOnly || running !== undefined;
  const backsUp = !project.remote && !project.copy && (options.before ? options.before === "on" : values["database.krv.backupBeforeMigration"]);
  const run = async (upTo?: string) => {
    setRunning(upTo ?? "");
    setDone("");
    try {
      const it = await migrate(id, project, upTo);
      if (it) setDone(`${it.count ? `${it.count} ${it.count === 1 ? "migration" : "migrations"} ran` : "Done"} in ${it.took} ms.${it.backup ? " How it was before is in Backups." : ""}`);
    } catch (e) {
      fail(e);
    } finally {
      setRunning(undefined);
    }
  };
  if (project.loose) return <div className="kp-page"><p className="hint">This database has other tables than the project, so the project's migrations are not for it.</p></div>;
  const state = none ? "They run when the database is made." : options.readOnly ? "This database is read only. Its Settings change that."
    : missing.length ? `${missing.length} of ${all.length} to run.${backsUp ? " A backup is made first." : ""} If one fails, ${project.remote ? "what it did stays." : "everything goes back to how it was."}`
    : changedOnly ? `Every migration ran, but these tables changed since: ${project.changed.join(", ")}. Run checks the rows and builds the indexes.`
    : all.length ? "Every migration ran." : "";
  return (
    <div className="kp-page">
      <div className="kp-head km-head">
        <button className="db-button main" disabled={locked || (!missing.length && !changedOnly)} onClick={() => void run()}>{running === "" ? "Running…" : changedOnly ? "Run" : "Run Missing"}</button>
        {environments.all.length > 0 && (
          <select aria-label="Environment" title="The project has a list of migrations for each" value={environments.now} disabled={running !== undefined} onChange={(e) => (setDone(""), setEnvironment(id, e.target.value))}>
            {!environments.now && <option value="">Environment</option>}
            {environments.all.map((name) => <option key={name}>{name}</option>)}
          </select>
        )}
        <span className="hint" role="status">{done || state}</span>
      </div>
      {!all.length && <p className="hint">The project has no migrations yet. A change of the tables that needs one writes it, in {project.paths.migrations}.</p>}
      {all.length > 0 && (
        <table className="kp-table km-table">
          <thead><tr><th /><th>Migration</th><th>Ran</th><th className="num">Took</th><th /></tr></thead>
          <tbody>
            {[...all].reverse().map((m) => (
              <tr key={m.file}>
                <td><span className={m.at ? "kp-sign good" : "kp-sign"}>{m.at ? "✓" : "–"}</span></td>
                <td><button className="krv-link" title={m.file} onClick={() => openFile(`${root}/${m.file}`)}>{m.name}</button></td>
                <td className={m.at ? undefined : "km-off"}>{m.at ? time(m.at) : m.at === 0 ? "Off in its file" : "Not yet"}</td>
                <td className="num">{m.took === null ? "" : `${m.took} ms`}</td>
                <td className="kp-acts">{m.at === null && !none && <button className="db-button" disabled={locked} title="Runs it and the missing ones before it, in order" onClick={() => void run(m.name)}>{running === m.name ? "Running…" : "Run up to Here"}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {others.length > 0 && (
        <>
          <h4>Ran here, but not in this list</h4>
          <p className="hint">{environments.all.length > 0 ? "They are of another environment, or their files are gone." : "Their files are gone, or are not in the project yet."}</p>
          <table className="kp-table km-table">
            <tbody>
              {others.map((m) => <tr key={m.name}><td><span className="kp-sign good">✓</span></td><td>{m.name}</td><td>{time(m.at)}</td><td className="num">{m.took} ms</td></tr>)}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
