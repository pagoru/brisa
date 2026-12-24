/** The backups of a database: made by Brisa before anything that could lose rows, or by hand. Each can be opened as a copy before it is put back. */
import { open, save } from "@tauri-apps/plugin-dialog";
import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { ask as confirm, message } from "@brisa/parts/dialog";
import { size } from "@brisa/parts/http/body";
import { useSettings } from "@brisa/parts/settings/store";
import { backupsOf, changed, krvBackup, krvBackups, krvDrop, krvReturn, krvSnapshot, time, type KrvProject, type KrvSaved } from "./api";
import { fail, useKrv } from "./use";

type Props = { id: string; project: KrvProject; onCopy: (backup: string) => void; onOptions: () => void };

export function Backups({ id, project, onCopy, onOptions }: Props) {
  const { values } = useSettings();
  const { value: list, error } = useKrv(id, () => krvBackups(id));
  const [file, setFile] = useState<{ path: string; restore: boolean }>();
  const [busy, setBusy] = useState(false);
  const act = (work: Promise<unknown>) => (setBusy(true), void work.then(() => changed(id), fail).finally(() => setBusy(false)));
  const back = async (b: KrvSaved) => {
    if (await confirm(`Put ${project.database} back as it was on ${time(b.at)}? ${b.since} ${b.since === 1 ? "row" : "rows"} changed since. How it is now is backed up first, so this can be undone.`, { title: "Backups", kind: "warning", okLabel: "Restore" })) act(krvReturn(id, b.name));
  };
  const drop = async (b: KrvSaved) => {
    if (await confirm(`Delete the backup of ${time(b.at)}?`, { title: "Backups", kind: "warning", okLabel: "Delete" })) act(krvDrop(id, b.name));
  };
  const pick = async (restore: boolean) => {
    const filters = [{ name: "Backup of deno-krv", extensions: ["krvb"] }], name = project.database.split("/").at(-1)!.replace(/\.\w+$/, "");
    const path = await (restore ? open({ multiple: false, title: "Import a backup file", filters }) : save({ title: "Export a backup file", defaultPath: `${name}.krvb`, filters }));
    if (path) setFile({ path: String(path), restore });
  };
  if (project.remote) return <div className="kp-page"><p className="hint">This database is remote. deno-krv backs up files only, so its backups are up to the service that keeps it.</p></div>;
  const { before, daily, keep } = project.options, on = (own: string, general: boolean) => (own ? own === "on" : general);
  const when = [on(before, values["database.krv.backupBeforeMigration"]) && "before each migration", on(daily, values["database.krv.dailyBackup"]) && "once a day"].filter(Boolean).join(" and ");
  return (
    <div className="kp-page">
      <div className="kp-head">
        <button className="db-button main" disabled={busy || !project.database} onClick={() => act(krvSnapshot(id))}>{busy ? "Working…" : "Back Up Now"}</button>
        <button className="db-button" disabled={!project.database} onClick={() => void pick(false)}>Export…</button>
        <button className="db-button" disabled={!project.database} onClick={() => void pick(true)}>Import…</button>
        <span className="hint">
          {when ? `Brisa also makes one ${when}, and keeps ${keep ?? values["database.krv.keepBackups"]}.` : "Brisa makes none by itself."} <button className="krv-link kd-inline" onClick={onOptions}>Change</button>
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
                <td className="hint">{b.since ? `${b.since} ${b.since === 1 ? "row" : "rows"} changed` : "No changes"}</td>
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
      <p className="hint">They are kept on this computer, in {backupsOf(project)}, which git ignores. Export makes one file with a password, to take it elsewhere.</p>
      {file && <FileDialog id={id} project={project} {...file} onClose={() => setFile(undefined)} />}
    </div>
  );
}

function FileDialog({ id, project, path, restore, onClose }: { id: string; project: KrvProject; path: string; restore: boolean; onClose: () => void }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = !!password && (restore || password === again);
  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    const ok = await krvBackup(id, path, password, restore).then(() => true, fail);
    onClose();
    if (!ok) return;
    changed(id);
    void message(restore ? `${project.database} is as it was in ${path}.` : `Saved in ${path}.`, { title: "Backups" });
  };
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog krv-dialog" onKeyDown={(e) => e.key === "Escape" && onClose()} onSubmit={(e) => void start(e)}>
        <strong>{restore ? "Import a backup file" : `Export ${project.database}`}</strong>
        <span className="hint db-cut" title={path}>{path}</span>
        <label>Password <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {!restore && <label>Again <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} /></label>}
        <span className="hint">
          {restore
            ? "This replaces every row and the secrets. How it is now is backed up first."
            : "It has the rows and the secrets, encrypted with this password. Without the password it cannot be opened."}
        </span>
        <div className="buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!ready || busy}>{busy ? "Working…" : restore ? "Import" : "Export"}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
