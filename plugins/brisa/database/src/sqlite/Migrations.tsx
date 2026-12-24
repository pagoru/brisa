/** The migrations of a database: which ran and when, and which are missing. */
import { useState } from "react";
import { useProject } from "@brisa/parts/project";
import { useSettings } from "@brisa/parts/settings/store";
import { time, type LiteProject } from "./api";
import { migrate } from "./use";

export function Migrations({ id, project }: { id: string; project: LiteProject }) {
  const { openFile, root } = useProject();
  const { values } = useSettings();
  const [running, setRunning] = useState<string>();
  const [done, setDone] = useState("");
  const { migrations: all, options, others } = project;
  const missing = all.filter((m) => m.at === null), none = !project.database;
  const locked = none || options.readOnly || running !== undefined;
  const backsUp = !project.copy && (options.before ? options.before === "on" : values["database.sqlite.backupBeforeMigration"]);
  const run = async (upTo?: string) => {
    setRunning(upTo ?? "");
    setDone("");
    const it = await migrate(id, project, upTo);
    if (it) setDone(`${it.count} ${it.count === 1 ? "migration" : "migrations"} ran in ${it.took} ms.${it.backup ? " How it was before is in Backups." : ""}`);
    setRunning(undefined);
  };
  if (project.loose) return <div className="kp-page"><p className="hint">{project.own ? "This database has other tables than the project, so the project's migrations are not for it." : "The project has no migrations yet. Use Migrations in Tables writes the tables of this database as the first one."}</p></div>;
  const state = none ? "They run when the database is made." : options.readOnly ? "This database is read only. Its Settings change that."
    : missing.length ? `${missing.length} of ${all.length} to run.${backsUp ? " A backup is made first." : ""} If one fails, everything goes back to how it was.`
    : all.length ? "Every migration ran." : "";
  return (
    <div className="kp-page">
      <div className="kp-head km-head">
        <button className="db-button main" disabled={locked || !missing.length} onClick={() => void run()}>{running === "" ? "Running…" : "Run Missing"}</button>
        <span className="hint" role="status">{done || state}</span>
      </div>
      {!all.length && <p className="hint">The project has no migrations yet. The first change of the tables writes one, in {project.paths.migrations}.</p>}
      {all.length > 0 && (
        <table className="kp-table km-table">
          <thead><tr><th /><th>Migration</th><th>Ran</th><th /></tr></thead>
          <tbody>
            {[...all].reverse().map((m) => (
              <tr key={m.file}>
                <td><span className={m.at !== null ? "kp-sign good" : "kp-sign"}>{m.at !== null ? "✓" : "–"}</span></td>
                <td><button className="krv-link" title={m.file} onClick={() => openFile(`${root}/${m.file}`)}>{m.name}</button></td>
                <td className={m.at !== null ? undefined : "km-off"}>{m.at === null ? "Not yet" : m.at ? time(m.at) : "Yes"}</td>
                <td className="kp-acts">{m.at === null && !none && <button className="db-button" disabled={locked} title="Runs it and the missing ones before it, in order" onClick={() => void run(m.name)}>{running === m.name ? "Running…" : "Run up to Here"}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {others.length > 0 && (
        <>
          <h4>Ran here, but not in this list</h4>
          <p className="hint">Their files are gone, or are not in the project yet.</p>
          <table className="kp-table km-table">
            <tbody>{others.map((m) => <tr key={m.name}><td><span className="kp-sign good">✓</span></td><td>{m.name}</td><td>{m.at ? time(m.at) : ""}</td></tr>)}</tbody>
          </table>
        </>
      )}
    </div>
  );
}
