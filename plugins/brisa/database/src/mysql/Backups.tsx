/** The backups of a database: dumps of all of it, made by Brisa before anything that could lose rows, or by hand. Each can be opened as a copy before it is put back. */
import { open, save } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { ask as confirm, message } from "@brisa/parts/dialog";
import { size } from "@brisa/parts/http/body";
import { useSettings } from "@brisa/parts/settings/store";
import { changed, myBackups, myDrop, myFile, myReturn, mySnapshot, time, type MyProject, type MySaved } from "./api";
import { useSure } from "./sure";
import { fail, useMysql } from "./use";

const tables = (n: number) => `${n} ${n === 1 ? "table" : "tables"}`;
type Props = { id: string; project: MyProject; onCopy: (backup: string) => void; onOptions: () => void };

export function Backups({ id, project, onCopy, onOptions }: Props) {
  const { values } = useSettings();
  const { value: list, error } = useMysql(id, () => myBackups(id));
  const sure = useSure();
  const [busy, setBusy] = useState(false);
  const act = (work: Promise<unknown>) => (setBusy(true), void work.then(() => changed(id), fail).finally(() => setBusy(false)));
  const back = async (b: MySaved) => {
    if (await sure({ always: true, text: `Put ${project.database} back as it was on ${time(b.at)}?${b.since ? ` ${tables(b.since)} changed since.` : ""} How it is now is backed up first, so this can be undone.`, ok: "Restore" })) act(myReturn(id, b.name));
  };
  const drop = async (b: MySaved) => {
    if (await confirm(`Delete the backup of ${time(b.at)}?`, { title: "Backups", kind: "warning", okLabel: "Delete" })) act(myDrop(id, b.name));
  };
  const take = async () => {
    const path = await save({ title: "Export a file that any MySQL can load", defaultPath: `${project.database}.sql.gz` });
    if (path) act(myFile(id, String(path), false).then(() => message(`${project.database} is in ${path}.`, { title: "Export" })));
  };
  const bring = async () => {
    const path = await open({ multiple: false, title: "Import a .sql file", filters: [{ name: "SQL", extensions: ["sql", "gz"] }] });
    if (path && await sure({ always: true, text: `Load ${path} into ${project.database}? Tables that are in both are replaced, if the file says so. How it is now is backed up first.`, ok: "Import" })) act(myFile(id, String(path), true));
  };
  const { before, daily, keep } = project.options, on = (own: string, general: boolean) => (own ? own === "on" : general);
  const when = [on(before, values["database.mysql.backupBeforeMigration"]) && "before each migration", on(daily, values["database.mysql.dailyBackup"]) && "once a day"].filter(Boolean).join(" and ");
  return (
    <div className="kp-page">
      <div className="kp-head">
        <button className="db-button main" disabled={busy} onClick={() => act(mySnapshot(id))}>{busy ? "Working…" : "Back Up Now"}</button>
        <button className="db-button" disabled={busy} onClick={() => void take()}>Export…</button>
        <button className="db-button" disabled={busy || project.options.readOnly} onClick={() => void bring()}>Import…</button>
        <span className="hint">
          {when ? `Brisa also makes one ${when}, and keeps ${keep ?? values["database.mysql.keepBackups"]}.` : "Brisa makes none by itself."} <button className="krv-link kd-inline" onClick={onOptions}>Change</button>
        </span>
      </div>
      {error && <div className="db-error">{error}</div>}
      {list?.length === 0 && <p className="hint">No backups yet.</p>}
      {!!list?.length && (
        <table className="kp-table">
          <thead><tr><th>When</th><th>Why</th><th className="num">Rows</th><th className="num">Size</th><th>Since then</th><th /></tr></thead>
          <tbody>
            {list.map((b) => (
              <tr key={b.name}>
                <td>{time(b.at)}</td>
                <td>{b.why}</td>
                <td className="num">{b.rows}</td>
                <td className="num">{size(b.size)}</td>
                <td className="hint">{b.since === null ? "" : b.since ? `${tables(b.since)} changed` : "No changes"}</td>
                <td className="kp-acts">
                  <button className="db-button" title="Look at it, or try it, without changing the database" onClick={() => onCopy(b.name)}>Open a Copy</button>
                  <button className="db-button" disabled={busy || project.options.readOnly} onClick={() => void back(b)}>Restore…</button>
                  <button className="db-button" disabled={busy} onClick={() => void drop(b)}>Delete…</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="hint">They are kept on this computer, in {project.backups}{!project.loose && !project.copy && ", which git ignores"}. Each is a .sql.gz that mysql can load anywhere. The app goes on while one is made. A database over {project.options.most} MB is only backed up by hand.</p>
    </div>
  );
}
