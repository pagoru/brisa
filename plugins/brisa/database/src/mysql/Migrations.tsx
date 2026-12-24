/** The migrations of a database: which ran and when, which are missing, and the one that stopped halfway. */
import { useState } from "react";
import { useProject } from "@brisa/parts/project";
import { useSettings } from "@brisa/parts/settings/store";
import { time, type MyProject } from "./api";
import { fail, useMigrate } from "./use";

export function Migrations({ id, project }: { id: string; project: MyProject }) {
  const { openFile } = useProject();
  const { values } = useSettings();
  const migrate = useMigrate(id, project);
  const [running, setRunning] = useState<string>();
  const [done, setDone] = useState("");
  const { migrations: all, options, elsewhere, stopped } = project;
  const missing = all.filter((m) => m.at === null), locked = options.readOnly || running !== undefined;
  const backsUp = !project.copy && (options.before ? options.before === "on" : values["database.mysql.backupBeforeMigration"]);
  const run = async (upTo?: string) => {
    setRunning(upTo ?? "");
    setDone("");
    try {
      const it = await migrate(upTo);
      if (it) setDone(`${it.count} ${it.count === 1 ? "migration" : "migrations"} ran in ${it.took} ms.${it.backup ? " How it was before is in Backups." : ""}`);
    } catch (e) {
      fail(e);
    } finally {
      setRunning(undefined);
    }
  };
  if (project.loose) return <div className="kp-page"><p className="hint">{project.own ? "This database is not made by the project's migrations, so they are not for it. Set Up… in its menu changes that." : "The project has no migrations yet. Use Migrations, in Tables, writes the tables of this database as the first one."}</p></div>;
  const state = options.readOnly ? "This database is read only. Its Settings change that."
    : missing.length ? `${missing.length} of ${all.length} to run.${backsUp ? " A backup is made first." : ""} MySQL keeps each statement as it runs, so one that fails goes on from there.`
    : all.length ? "Every migration ran." : "";
  return (
    <div className="kp-page">
      <div className="kp-head km-head">
        <button className="db-button main" disabled={locked || !missing.length} onClick={() => void run()}>{running === "" ? "Running…" : stopped ? "Go On from There" : "Run Missing"}</button>
        <span className="hint" role="status">{done || state}</span>
      </div>
      {!all.length && <p className="hint">The project has no migrations yet. The first change of the tables writes one, in {project.paths.migrations}.</p>}
      {all.length > 0 && (
        <table className="kp-table km-table">
          <thead><tr><th /><th>Migration</th><th>Ran</th><th className="num">Took</th><th /></tr></thead>
          <tbody>
            {[...all].reverse().map((m) => {
              const half = stopped?.name === m.name;
              return (
                <tr key={m.name}>
                  <td><span className={half ? "kp-sign bad" : m.at ? "kp-sign good" : "kp-sign"}>{half ? "!" : m.at ? "✓" : "–"}</span></td>
                  <td>
                    <button className="krv-link" title={m.file} onClick={() => openFile(m.file)}>{m.name}</button>
                    {half && <div className="hint">{stopped.error} What ran before stays.<pre className="sl-sql">{stopped.sql}</pre></div>}
                  </td>
                  <td className={m.at ? undefined : "km-off"}>{half ? `Stopped at ${stopped.at} of ${stopped.of}` : m.at ? time(m.at) : "Not yet"}</td>
                  <td className="num">{m.took === null ? "" : `${m.took} ms`}</td>
                  <td className="kp-acts">{m.at === null && !half && <button className="db-button" disabled={locked} title="Runs it and the missing ones before it, in order" onClick={() => void run(m.name)}>{running === m.name ? "Running…" : "Run up to Here"}</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {elsewhere.length > 0 && (
        <>
          <h4>Ran here, but not in this list</h4>
          <p className="hint">Their files are gone, or are not in the project yet, as when they are of another branch.</p>
          <table className="kp-table km-table">
            <tbody>
              {elsewhere.map((m) => <tr key={m.name}><td><span className="kp-sign good">✓</span></td><td>{m.name}</td><td>{time(m.at)}</td><td className="num">{m.took !== null && `${m.took} ms`}</td></tr>)}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
