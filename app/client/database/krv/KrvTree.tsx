/** The tables, queries and migrations of a Deno KRV connection, in the tree of the Database card. */
import { useEffect, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ask as confirm, message } from "../../dialog";
import type { MenuItem } from "../../git/popups";
import { icons } from "../../icons";
import { useProject } from "../../project";
import type { Connection } from "../api";
import { failure, said } from "../format";
import { ask, refreshQueries } from "../store";
import { changed, krvBackup, krvMigrate, krvMigrations, krvPurge, krvTables, time, type KrvMigrationInfo, type KrvTableInfo } from "./api";
import "./krv.css";

type RowProps = { depth: number; open?: boolean; title?: string; onClick: () => void; onMenu?: (e: MouseEvent) => void; children: ReactNode };
type Props = {
  connection: Connection;
  filter: string;
  row: (props: RowProps) => ReactNode;
  queries: ReactNode;
  onMenu: (e: MouseEvent, items: MenuItem[]) => void;
  onTable: (table: string, where?: string) => void;
};

export const fail = (e: unknown) => void message(said(failure(e)), { title: "Database", kind: "error" });

/** Reads again when a card changed something. */
export function useKrv<T>(id: string, get: () => Promise<T>, keys: unknown[] = []) {
  const [state, setState] = useState<{ value?: T; error?: string }>({});
  useEffect(() => {
    let gone = false;
    const read = () => void ask(id, get()).then((value) => !gone && setState({ value }), (e) => !gone && setState({ error: said(failure(e)) }));
    const hear = (e: Event) => (e as CustomEvent).detail === id && read();
    read();
    addEventListener("brisa:krv", hear);
    return () => {
      gone = true;
      removeEventListener("brisa:krv", hear);
    };
  }, [id, ...keys]);
  return state;
}

/** What a migration will do, asked once. Answers whether it ran. */
export async function migrate(connection: Connection, pending: KrvMigrationInfo[]) {
  const file = connection.krv!.where === "file";
  const what = pending.map((m) => m.name).join("\n");
  const safe = file
    ? "The file is copied first, and put back if anything fails."
    : "This is a remote database: deno-krv makes no backup of it, so a migration that fails halfway stays that way.";
  if (!await confirm(`Run ${pending.length === 1 ? "this migration" : "these migrations"} on ${connection.name}?\n\n${what}\n\n${safe}`, { title: "Database", kind: "warning", okLabel: "Run" })) return;
  await krvMigrate(connection.id).catch(fail);
  changed(connection.id);
}

export function KrvTree({ connection, filter, row: Row, queries, onMenu, onTable }: Props) {
  const { id } = connection;
  const { openFile, root } = useProject();
  const { value: tables, error } = useKrv(id, () => krvTables(id));
  const { value: migrations } = useKrv(id, () => krvMigrations(id));
  const [shown, setShown] = useState(false);
  const [running, setRunning] = useState(false);
  useEffect(() => void refreshQueries(id).catch(() => {}), []);
  if (error) return <div className="db-error">{error}</div>;
  if (!tables) return <div className="db-note">Reading…</div>;
  const wanted = filter.trim().toLowerCase();
  const list = tables.filter((t) => t.name.toLowerCase().includes(wanted));
  const pending = migrations?.filter((m) => !m.at) ?? [];
  const run = async () => {
    setRunning(true);
    await migrate(connection, pending);
    setRunning(false);
  };
  const menu = (t: KrvTableInfo): MenuItem[] => [
    { label: "Open", run: () => onTable(t.name) },
    { label: "Copy Name", run: () => void navigator.clipboard.writeText(t.name) },
    { label: "Go to Definition", run: () => openFile(`${root}/${connection.krv!.file}`) },
    { label: "Refresh Tables", run: () => changed(id) },
  ];
  return (
    <>
      {pending.length > 0 && (
        <div className="krv-pending">
          <span>{pending.length === 1 ? "A migration is" : `${pending.length} migrations are`} pending, so rows can only be read.</span>
          <button className="db-button" disabled={running} onClick={() => void run()}>{running ? "Running…" : "Run…"}</button>
        </div>
      )}
      {queries}
      {!list.length && <div className="db-note">No table has that name.</div>}
      {list.map((t) => (
        <Row key={t.name} depth={1} title={`Key: ${t.key.join(" / ")}`} onClick={() => onTable(t.name)} onMenu={(e) => onMenu(e, menu(t))}>
          {icons.table}
          <span>{t.name}</span>
          <span className="hint">{t.key.some((p) => p.startsWith("{")) ? t.count : "one value"}{t.deleted > 0 && `, ${t.deleted} deleted`}</span>
        </Row>
      ))}
      <Row depth={1} open={shown} onClick={() => setShown(!shown)}>
        <span>Migrations</span>
        <span className="hint">{pending.length ? `${pending.length} pending` : migrations?.length}</span>
      </Row>
      {shown && migrations?.map((m) => (
        <Row key={m.name} depth={2} title={m.file} onClick={() => openFile(`${root}/${m.file}`)}>
          <span className={m.at ? "db-dot open" : "db-dot"} />
          <span>{m.name}</span>
          <span className="hint">{m.at ? `${time(m.at)}, ${m.took} ms` : "pending"}</span>
        </Row>
      ))}
    </>
  );
}

/** What the menu of a connection has more for Deno KRV. */
export const krvMenu = (c: Connection, isOpen: boolean, onBackup: (restore: boolean) => void): MenuItem[] => [
  "separator",
  { label: "Back Up…", disabled: !isOpen || c.krv?.where !== "file", hint: c.krv?.where === "file" ? undefined : "Files only", run: () => onBackup(false) },
  { label: "Restore a Backup…", disabled: !isOpen || c.krv?.where !== "file", hint: c.krv?.where === "file" ? undefined : "Files only", run: () => onBackup(true) },
  {
    label: "Purge Deleted Rows…",
    disabled: !isOpen,
    run: async () => {
      if (!await confirm("Clear the references to deleted rows whose time is up? Rows that can still be restored stay.", { title: "Database", okLabel: "Purge" })) return;
      await krvPurge(c.id).then((n) => message(n ? `${n} deleted rows are gone for good.` : "No deleted row is past its time.", { title: "Database" }), fail);
      changed(c.id);
    },
  },
];

export function BackupDialog({ connection, restore, onClose }: { connection: Connection; restore: boolean; onClose: () => void }) {
  const [path, setPath] = useState("backups/app-2026-12-23.krvb");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = !!password && (restore || password === again);
  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    await krvBackup(connection.id, path, password, restore).catch(fail);
    onClose();
    void message(restore ? `${connection.name} is as it was in ${path}.` : `Saved in ${path}.`, { title: "Database" });
  };
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog krv-dialog" onKeyDown={(e) => e.key === "Escape" && onClose()} onSubmit={(e) => void start(e)}>
        <strong>{restore ? `Restore a backup of ${connection.name}` : `Back up ${connection.name}`}</strong>
        <label>File <input value={path} onChange={(e) => setPath(e.target.value)} /></label>
        <label>Password <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {!restore && <label>Again <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} /></label>}
        <span className="hint">
          {restore
            ? "This replaces every row and the secrets. Close other programs that have the database open."
            : "It has the rows and the secrets, encrypted with this password. Without the password it cannot be opened."}
        </span>
        <div className="buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!ready || busy}>{busy ? "Working…" : restore ? "Restore" : "Back Up"}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
