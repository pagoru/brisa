/** The backups of a database: made by Brisa before anything that could lose rows, or by hand. Each can be opened as a copy before it is put back. */
import { useState } from "react";
import { ask as confirm } from "@brisa/parts/dialog";
import { size } from "@brisa/parts/http/body";
import { useSettings } from "@brisa/parts/settings/store";
import { changed, time } from "../krv/api";
import { kvBackups, kvDrop, kvReturn, kvSnapshot, type KvInfo, type KvSaved } from "./api";
import { fail, useKrv } from "../krv/use";

type Props = { id: string; project: KvInfo; onCopy: (backup: string) => void; onOptions: () => void };

export function Backups({ id, project, onCopy, onOptions }: Props) {
  const { values } = useSettings();
  const { value: list, error } = useKrv(id, () => kvBackups(id));
  const [busy, setBusy] = useState(false);
  const act = (work: Promise<unknown>) => (setBusy(true), void work.then(() => changed(id), fail).finally(() => setBusy(false)));
  const back = async (b: KvSaved) => {
    if (await confirm(`Put ${project.database} back as it was on ${time(b.at)}? ${b.since} ${b.since === 1 ? "entry" : "entries"} changed since. How it is now is backed up first, so this can be undone.`, { title: "Backups", kind: "warning", okLabel: "Restore" })) act(kvReturn(id, b.name));
  };
  const drop = async (b: KvSaved) => {
    if (await confirm(`Delete the backup of ${time(b.at)}?`, { title: "Backups", kind: "warning", okLabel: "Delete" })) act(kvDrop(id, b.name));
  };
  if (project.remote) return <div className="kp-page"><p className="hint">This database is remote. Its backups are up to the service that keeps it. Try on a Copy reads all of it into a file here.</p></div>;
  const { daily, keep } = project.options;
  const when = (daily ? daily === "on" : values["database.kv.dailyBackup"]) ? "before entries are cleared and once a day" : "before entries are cleared";
  return (
    <div className="kp-page">
      <div className="kp-head">
        <button className="db-button main" disabled={busy || !project.database} onClick={() => act(kvSnapshot(id))}>{busy ? "Working…" : "Back Up Now"}</button>
        <span className="hint">
          {`Brisa also makes one ${when}, and keeps ${keep ?? values["database.kv.keepBackups"]}.`} <button className="krv-link kd-inline" onClick={onOptions}>Change</button>
        </span>
      </div>
      {error && <div className="db-error">{error}</div>}
      {list?.length === 0 && <p className="hint">No backups yet.</p>}
      {!!list?.length && (
        <table className="kp-table">
          <thead><tr><th>When</th><th>Why</th><th className="num">Entries</th><th className="num">Size</th><th>Since then</th><th /></tr></thead>
          <tbody>
            {list.map((b) => (
              <tr key={b.name}>
                <td>{time(b.at)}</td>
                <td>{b.why}</td>
                <td className="num">{b.rows}</td>
                <td className="num">{size(b.size)}</td>
                <td className="hint">{b.since ? `${b.since} ${b.since === 1 ? "entry" : "entries"} changed` : "No changes"}</td>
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
      <p className="hint">They are kept on this computer, in {project.own ? "a folder next to it" : `${project.folder}backups`}, which git ignores. Each is a database file of its own, which any program with Deno KV can open.</p>
    </div>
  );
}
