/** One row as a form beside the grid: its columns by type, and the rows that it refers to and that refer to it. */
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Edits } from "../edits";
import { failure, said } from "@brisa/parts/database/format";
import { keySql, liteNames, liteRefs, liteTry, plainOf, type LiteField, type LiteRef, type LiteRow, type LiteTableInfo, type LiteTried } from "./api";
import { literalText } from "./language";

/** `[3]` as `3`, and a key of several columns as `3 / mug-blue`. */
export const keyText = (key: string) => (JSON.parse(key) as unknown[]).map((v) => (typeof v === "object" ? keySql(v) : v)).join(" / ");

type FieldProps = { id: string; field: LiteField; text: string | null; edited?: boolean; disabled?: boolean; isNew?: boolean; onChange: (text: string | null) => void; children?: ReactNode };

function FieldRow({ id, field: f, text, edited, disabled, isNew, onChange, children }: FieldProps) {
  const [names, setNames] = useState<{ id: string; name: string }[]>();
  useEffect(() => void (f.ref && liteNames(id, f.ref.table).then(setNames, () => {})), [f.ref?.table]);
  const off = disabled || f.plain === "blob" || f.generated || (f.key && !isNew), given = f.default ?? (f.key && f.plain === "number" && !f.ref ? "the next number" : undefined);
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
    : f.plain === "json"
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
  table: LiteTableInfo;
  row: LiteRow;
  edits?: Edits[string];
  locked: boolean;
  onChange: (field: LiteField, text: string | null) => void;
  onTable: (table: string, where: string) => void;
  onDelete: () => void;
  onClose: () => void;
};

export function RowPanel({ id, table, row, edits, locked, onChange, onTable, onDelete, onClose }: Props) {
  const [refs, setRefs] = useState<LiteRef[]>();
  useEffect(() => {
    let gone = false;
    setRefs(undefined);
    void liteRefs(id, table, row.key).then((r) => !gone && setRefs(r), () => {});
    return () => void (gone = true);
  }, [row]);
  const title = `${table.name} / ${keyText(row.key)}`;
  return (
    <aside className="krv-row">
      <div className="db-bar">
        <b className="db-cut" title={title}>{title}</b>
        <span className="db-gap" />
        <button onClick={onClose}>Close</button>
      </div>
      <div className="krv-fields">
        {table.fields.map((f) => {
          const edit = edits?.[f.name], text = edit ? edit.value : plainOf(row.values[f.name] ?? null);
          return (
            <FieldRow key={f.name} id={id} field={f} text={text} edited={!!edit} disabled={locked} onChange={(to) => onChange(f, to)}>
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

export function NewRow({ id, table, onInsert, onClose }: { id: string; table: LiteTableInfo; onInsert: (cells: Record<string, string | null>) => Promise<void>; onClose: () => void }) {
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
        {table.fields.filter((f) => f.plain !== "blob" && !f.generated).map((f) => (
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

export function DeleteDialog({ id, table, row, onDelete, onClose }: { id: string; table: LiteTableInfo; row: string; onDelete: () => Promise<void>; onClose: () => void }) {
  const [tried, setTried] = useState<LiteTried>();
  const [error, setError] = useState("");
  useEffect(() => void liteTry(id, table, row).then(setTried, (e) => (setTried({ gone: [], emptied: [], stopped: "" }), setError(said(failure(e))))), []);
  if (!tried) return null;
  const say = (r: { table: string; count: number }) => `${r.count} ${r.count === 1 ? "row" : "rows"} of ${r.table}`;
  const go = () => void onDelete().then(onClose, (e) => setError(said(failure(e))));
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog krv-dialog" onKeyDown={(e) => e.key === "Escape" && onClose()} onSubmit={(e) => (e.preventDefault(), go())}>
        <strong>Delete {table.name} / {keyText(row)}?</strong>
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
