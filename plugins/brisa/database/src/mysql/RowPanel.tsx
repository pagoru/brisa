/** One row as a form beside the grid: its columns by type, and the rows that it refers to and that refer to it. */
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Edits } from "../edits";
import { failure, said } from "@brisa/parts/database/format";
import { dbCell, type Cell, type Whole } from "@brisa/parts/database/api";
import { connectionOf, myNames, myRefs, myTry, plainOf, type MyField, type MyRef, type MyTableInfo, type MyTried } from "./api";
import { literalText } from "./language";

type FieldProps = { id: string; field: MyField; text: string | null; edited?: boolean; disabled?: boolean; isNew?: boolean; onChange: (text: string | null) => void; children?: ReactNode };

function FieldRow({ id, field: f, text, edited, disabled, isNew, onChange, children }: FieldProps) {
  const [names, setNames] = useState<{ id: string; name: string }[]>();
  useEffect(() => void (f.ref && myNames(id, f.ref.table).then(setNames, () => {})), [f.ref?.table]);
  const off = disabled || f.fixed || f.plain === "blob" || (f.key && !isNew), given = f.default ?? (f.auto ? "the next number" : undefined);
  const none = isNew && given ? `${given} when empty` : f.optional ? "NULL" : isNew ? "Required" : "";
  const pick = f.ref || f.options || f.plain === "boolean";
  const input = pick
    ? (
      <select aria-label={f.name} disabled={off} value={text ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        {(f.optional || text === null) && <option value="">{none || "Choose…"}</option>}
        {f.ref ? <>{text !== null && !names?.some((n) => n.id === text) && <option value={text}>{text}</option>}{names?.map((n) => <option key={n.id} value={n.id}>{n.name && n.name !== n.id ? `${n.name} (${n.id})` : n.id}</option>)}</>
          : f.plain === "boolean" ? <><option value="1">yes</option><option value="0">no</option></> : f.options!.map((o) => <option key={o}>{o}</option>)}
      </select>
    )
    : f.plain === "json" || (text?.includes("\n") ?? false) || /text$/.test(f.type)
    ? <textarea aria-label={f.name} rows={2} spellCheck={false} disabled={off} value={text ?? ""} placeholder={none} onChange={(e) => onChange(e.target.value || null)} />
    : <input aria-label={f.name} disabled={off} spellCheck={false} value={text ?? ""} placeholder={none} onChange={(e) => onChange(e.target.value === "" && (f.optional || isNew || f.plain === "number") ? null : e.target.value)} />;
  return (
    <div className={edited ? "krv-field edited" : "krv-field"}>
      <span className="krv-name">{f.name}{f.key && <span className="hint"> key</span>}</span>
      <span className="hint krv-type" title={f.type}>{f.type}</span>
      {input}
      {children}
    </div>
  );
}

type Props = {
  id: string;
  table: MyTableInfo;
  /** What the rows were asked with. */
  name: string;
  /** Its key, as someone reads it. */
  title: string;
  row: { key: string; at: number; values: Record<string, Cell> };
  edits?: Edits[string];
  locked: boolean;
  /** `before`: the whole old value, where the rows only have its start. */
  onChange: (field: MyField, text: string | null, before?: string) => void;
  onTable: (table: string, where: string) => void;
  onDelete: () => void;
  onClose: () => void;
};

export function RowPanel({ id, name, title: key, table, row, edits, locked, onChange, onTable, onDelete, onClose }: Props) {
  const [refs, setRefs] = useState<MyRef[]>();
  useEffect(() => {
    let gone = false;
    setRefs(undefined);
    void myRefs(id, table.name, row.key).then((r) => !gone && setRefs(r), () => {});
    return () => void (gone = true);
  }, [row]);
  /** Long values come apart. */
  const [whole, setWhole] = useState<Record<string, Whole>>({});
  useEffect(() => {
    let gone = false;
    setWhole({});
    Object.entries(row.values).forEach(([column, cell], i) => {
      if (cell !== null && typeof cell === "object" && !cell.binary) void dbCell(connectionOf(id), name, row.at, i).then((w) => !gone && setWhole((all) => ({ ...all, [column]: w })), () => {});
    });
    return () => void (gone = true);
  }, [row]);
  const title = `${table.name} / ${key}`;
  return (
    <aside className="krv-row">
      <div className="db-bar">
        <b className="db-cut" title={title}>{title}</b>
        <span className="db-gap" />
        <button onClick={onClose}>Close</button>
      </div>
      <div className="krv-fields">
        {table.fields.map((f) => {
          const edit = edits?.[f.name], cell = row.values[f.name] ?? null, all = whole[f.name], cut = cell !== null && typeof cell === "object" && (!all || all.cut);
          const text = edit ? edit.value : all?.text ?? plainOf(cell);
          return (
            <FieldRow key={f.name} id={id} field={f} text={text} edited={!!edit} disabled={locked || cut} onChange={(to) => onChange(f, to, all?.text)}>
              {f.ref && text !== null && <button className="krv-link" onClick={() => onTable(f.ref!.table, literalText(f.ref!.field, text))}>Open in {f.ref.table}</button>}
            </FieldRow>
          );
        })}
        {table.incoming.length > 0 && <h4>Used by</h4>}
        {refs?.map((r) => (
          <button key={r.table + r.field} className="krv-link" disabled={!r.count} onClick={() => onTable(r.table, r.where)}>
            {r.count} {r.count === 1 ? "row" : "rows"} of {r.table} <span className="hint">by {r.field}</span>
          </button>
        ))}
        <div className="db-buttons krv-end"><button disabled={locked} onClick={onDelete}>Delete…</button></div>
      </div>
    </aside>
  );
}

export function NewRow({ id, table, onInsert, onClose }: { id: string; table: MyTableInfo; onInsert: (cells: Record<string, string | null>) => Promise<void>; onClose: () => void }) {
  const [cells, setCells] = useState<Record<string, string | null>>({});
  const [error, setError] = useState("");
  const insert = () => {
    setError("");
    void onInsert(Object.fromEntries(Object.entries(cells).filter(([, v]) => v !== null))).catch((e) => setError(said(failure(e))));
  };
  return (
    <aside className="krv-row">
      <div className="db-bar"><b>New row of {table.name}</b><span className="db-gap" /></div>
      <div className="krv-fields">
        {table.fields.filter((f) => f.plain !== "blob" && !f.fixed).map((f) => (
          <FieldRow key={f.name} id={id} field={f} text={cells[f.name] ?? null} isNew onChange={(to) => setCells({ ...cells, [f.name]: to })} />
        ))}
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="db-buttons krv-end">
          <button className="main" onClick={insert}>Insert</button>
          <button onClick={onClose}>Cancel</button>
        </div>
      </div>
    </aside>
  );
}

export function DeleteDialog({ id, table, row, title, onDelete, onClose }: { id: string; table: MyTableInfo; row: string; title: string; onDelete: () => Promise<void>; onClose: () => void }) {
  const [tried, setTried] = useState<MyTried>();
  const [error, setError] = useState("");
  useEffect(() => void myTry(id, table.name, row).then(setTried, (e) => (setTried({ gone: [], emptied: [], stopped: "" }), setError(said(failure(e))))), []);
  if (!tried) return null;
  const say = (r: { table: string; count: number }) => `${r.count} ${r.count === 1 ? "row" : "rows"} of ${r.table}`;
  const go = () => void onDelete().then(onClose, (e) => setError(said(failure(e))));
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog krv-dialog" onKeyDown={(e) => e.key === "Escape" && onClose()} onSubmit={(e) => (e.preventDefault(), go())}>
        <strong>Delete {table.name} / {title}?</strong>
        {tried.stopped
          ? <span>{tried.stopped}</span>
          : (
            <>
              {tried.gone.length + tried.emptied.length > 0
                ? <ul className="sl-gone">{tried.gone.map((r) => <li key={r.table}>{say(r)} {r.count === 1 ? "is" : "are"} deleted too</li>)}{tried.emptied.map((r) => <li key={r.table}>{say(r)} {r.count === 1 ? "stays" : "stay"}, without it</li>)}</ul>
                : <span className="hint">No other row refers to it.</span>}
              <span className="hint">A deleted row only comes back with a backup.</span>
            </>
          )}
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="buttons">
          <button type="button" autoFocus={!!tried.stopped} onClick={onClose}>{tried.stopped ? "Close" : "Cancel"}</button>
          {!tried.stopped && <button className="primary" autoFocus>Delete</button>}
        </div>
      </form>
    </div>,
    document.body,
  );
}
