/** The backups of a database: whole SQLite files, made by Brisa before anything that could lose rows, or by hand. Each can be opened as a copy before it is put back. */
import { useState } from "react";
import { ask as confirm } from "@brisa/parts/dialog";
import { size } from "@brisa/parts/http/body";
import { useSettings } from "@brisa/parts/settings/store";
import { backupsOf, changed, liteBackups, liteDrop, liteReturn, liteSnapshot, time, type LiteProject, type LiteSaved } from "./api";
import { fail, useLite } from "./use";

type Props = { id: string; project: LiteProject; onCopy: (backup: string) => void; onOptions: () => void };

export function Backups({ id, project, onCopy, onOptions }: Props) {
  const { values } = useSettings();
  const { value: list, error } = useLite(id, () => liteBackups(id));
  const [busy, setBusy] = useState(false);
  const act = (work: Promise<unknown>) => (setBusy(true), void work.then(() => changed(id), fail).finally(() => setBusy(false)));
  const back = async (b: LiteSaved) => {
    if (await confirm(`Put ${project.database} back as it was on ${time(b.at)}? ${b.since === null ? "" : `${b.since} ${b.since === 1 ? "row" : "rows"} changed since. `}How it is now is backed up first, so this can be undone.`, { title: "Backups", kind: "warning", okLabel: "Restore" })) act(liteReturn(id, b.name));
  };
  const drop = async (b: LiteSaved) => {
    if (await confirm(`Delete the backup of ${time(b.at)}?`, { title: "Backups", kind: "warning", okLabel: "Delete" })) act(liteDrop(id, b.name));
  };
  const { before, daily, keep } = project.options, on = (own: string, general: boolean) => (own ? own === "on" : general);
  const when = [on(before, values["database.sqlite.backupBeforeMigration"]) && "before each migration", on(daily, values["database.sqlite.dailyBackup"]) && "once a day"].filter(Boolean).join(" and ");
  return (
    <div className="kp-page">
      <div className="kp-head">
        <button className="db-button main" disabled={busy || !project.database} onClick={() => act(liteSnapshot(id))}>{busy ? "Working…" : "Back Up Now"}</button>
        <span className="hint">
          {when ? `Brisa also makes one ${when}, and keeps ${keep ?? values["database.sqlite.keepBackups"]}.` : "Brisa makes none by itself."} <button className="krv-link kd-inline" onClick={onOptions}>Change</button>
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
                <td className="hint">{b.since === null ? "" : b.since ? `${b.since} ${b.since === 1 ? "row" : "rows"} changed` : "No changes"}</td>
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
      <p className="hint">They are kept on this computer, in {backupsOf(project)}, which git ignores. Each is a whole SQLite file, safe to copy elsewhere or to open with any other tool.</p>
    </div>
  );
}
