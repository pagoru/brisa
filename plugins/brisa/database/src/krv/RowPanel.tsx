/** One row as a form beside the grid: its fields by type, and the rows that it refers to and that refer to it. */
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Edits } from "../edits";
import { failure, said } from "@brisa/parts/database/format";
import { cellOf, krvCompare, krvNames, krvRefs, STORED, whereOf, type KrvField, type KrvRef, type KrvRowData, type KrvTableInfo } from "./api";

type FieldProps = { id: string; field: KrvField; text: string | null; edited?: boolean; disabled?: boolean; isNew?: boolean; onChange: (text: string | null) => void; children?: ReactNode };

function FieldRow({ id, field: f, text, edited, disabled, isNew, onChange, children }: FieldProps) {
  const [names, setNames] = useState<{ id: string; name: string }[]>();
  useEffect(() => void (f.ref && krvNames(id, f.ref).then(setNames, () => {})), [f.ref]);
  const off = disabled || !!f.fixed || (f.key && !isNew);
  const empty = f.key && isNew ? "Generated when empty" : text === null ? (f.optional ? "undefined" : isNew ? "Required" : "") : "";
  const hash = f.stored === "*" || f.stored === "#";
  const input = f.plain === "boolean" || f.plain === "option"
    ? (
      <select disabled={off} value={text ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        {(f.optional || text === null) && <option value="">{f.optional ? "undefined" : "Choose…"}</option>}
        {(f.options ?? ["true", "false"]).map((o) => <option key={o}>{o}</option>)}
      </select>
    )
    : f.ref
    ? (
      <select disabled={off} value={text ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        {(f.optional || text === null) && <option value="">{f.optional ? "undefined" : "Choose…"}</option>}
        {text !== null && !names?.some((n) => n.id === text) && <option value={text}>{text}</option>}
        {names?.map((n) => <option key={n.id} value={n.id}>{n.name && n.name !== n.id ? `${n.name} (${n.id.length > 12 ? `…${n.id.slice(-6)}` : n.id})` : n.id}</option>)}
      </select>
    )
    : f.plain === "json"
    ? <textarea rows={2} spellCheck={false} disabled={off} value={text ?? ""} placeholder={empty} onChange={(e) => onChange(e.target.value || null)} />
    : <input disabled={off} spellCheck={false} value={hash && !edited && !isNew ? "" : text ?? ""} placeholder={hash && !isNew ? (text === null ? "undefined" : "Hashed. Type a new one") : empty} onChange={(e) => onChange(e.target.value || null)} />;
  return (
    <div className={edited ? "krv-field edited" : "krv-field"}>
      <span className="krv-name">{f.name}{f.key && <span className="hint"> key</span>}{f.stored && <span className="hint"> {STORED[f.stored] ?? f.stored}</span>}</span>
      <span className="hint krv-type" title={f.type}>{f.type}</span>
      {input}
      {children}
    </div>
  );
}

type Props = {
  id: string;
  table: KrvTableInfo;
  row: KrvRowData;
  name: string;
  edits?: Edits[string];
  locked: boolean;
  onChange: (field: KrvField, text: string | null) => void;
  onTable: (table: string, where: string) => void;
  onDelete: () => void;
  onRestore: () => void;
  onClose: () => void;
};

export function RowPanel({ id, table, row, edits, locked, onChange, onTable, onDelete, onRestore, onClose }: Props) {
  const [refs, setRefs] = useState<KrvRef[]>();
  const [check, setCheck] = useState("");
  const [answer, setAnswer] = useState("");
  useEffect(() => {
    let gone = false;
    setRefs(undefined);
    setCheck("");
    setAnswer("");
    void krvRefs(id, table.name, row.key).then((r) => !gone && setRefs(r), () => {});
    return () => void (gone = true);
  }, [JSON.stringify(row.key), row.version]);
  const deleted = row.values.deletedAt !== undefined;
  const compare = (field: string) => void krvCompare(id, row.key, field, check).then((same) => setAnswer(same ? "It matches." : "It does not match."), (e) => setAnswer(said(failure(e))));
  return (
    <aside className="krv-row">
      <div className="db-bar">
        <b className="db-cut" title={row.key.join(" / ")}>{row.key.join(" / ")}</b>
        <span className="db-gap" />
        <button onClick={onClose}>Close</button>
      </div>
      <div className="krv-fields">
        {deleted && (
          <div className="krv-pending">
            <span>Deleted. It is gone for good on {cellOf(row.values.expireAt, "time") as string}.</span>
            <button className="db-button" disabled={locked} onClick={onRestore}>Restore</button>
          </div>
        )}
        {table.fields.map((f) => {
          const old = cellOf(row.values[f.name], f.plain) as string | null;
          if (f.name === "expireAt" && old === null) return null;
          const edit = edits?.[f.name];
          const text = edit ? edit.value : old;
          return (
            <FieldRow key={f.name} id={id} field={f} text={text} edited={!!edit} disabled={locked || deleted} onChange={(to) => onChange(f, to)}>
              {f.ref && text !== null && <button className="krv-link" onClick={() => onTable(f.ref!, whereOf(keyOf(f), text))}>Open in {f.ref}</button>}
              {f.stored === "*" && old !== null && (
                <form className="db-file" onSubmit={(e) => (e.preventDefault(), compare(f.name))}>
                  <input value={check} placeholder="Check a password" onChange={(e) => (setCheck(e.target.value), setAnswer(""))} />
                  <button disabled={!check}>Check</button>
                  {answer && <span className="hint krv-answer">{answer}</span>}
                </form>
              )}
            </FieldRow>
          );
        })}
        {table.incoming.length > 0 && <h4>Used by</h4>}
        {refs?.map((r) => (
          <button key={r.table + r.field} className="krv-link" disabled={!r.count} onClick={() => onTable(r.table, whereOf(r.field, String(row.key.at(-1))))}>
            {r.count} {r.count === 1 ? "row" : "rows"} of {r.table} <span className="hint">by {r.field}</span>
          </button>
        ))}
        {!deleted && <div className="db-buttons krv-end"><button disabled={locked} onClick={onDelete}>Delete…</button></div>}
      </div>
    </aside>
  );
}
/** The key field that a reference points to: `{users.userId}` is the `id` of `users`. Filled by the card, which knows the tables. */
export const keys: Record<string, string> = {};
const keyOf = (f: KrvField) => keys[f.ref!] ?? "id";

export function NewRow({ id, table, onInsert, onClose }: { id: string; table: KrvTableInfo; onInsert: (cells: Record<string, string | null>) => Promise<void>; onClose: () => void }) {
  const [cells, setCells] = useState<Record<string, string | null>>({});
  const [error, setError] = useState("");
  const insert = () => {
    setError("");
    const given = Object.fromEntries(Object.entries(cells).filter(([, v]) => v !== null));
    void onInsert(given).catch((e) => setError(said(failure(e))));
  };
  return (
    <aside className="krv-row">
      <div className="db-bar"><b>New row of {table.name}</b><span className="db-gap" /></div>
      <div className="krv-fields">
        {table.fields.filter((f) => !f.fixed).map((f) => (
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

export type Way = { soft?: number; cascade?: boolean | "unset" };

export function DeleteDialog({ id, table, row, onDelete, onClose }: { id: string; table: KrvTableInfo; row: KrvRowData; onDelete: (way: Way) => Promise<void>; onClose: () => void }) {
  const [refs, setRefs] = useState<KrvRef[]>();
  const [way, setWay] = useState<"soft" | "unset" | "all">("soft");
  const [days, setDays] = useState(30);
  const [error, setError] = useState("");
  useEffect(() => void krvRefs(id, table.name, row.key).then((r) => setRefs(r.filter((x) => x.count))), []);
  if (!refs) return null;
  const say = (list: KrvRef[]) => list.map((r) => `${r.count} of ${r.table}`).join(", ");
  const needed = refs.filter((r) => r.required);
  const loose = refs.filter((r) => !r.required);
  const option = (value: typeof way, label: ReactNode, hint: string) => (
    <label className="krv-way">
      <input type="radio" name="way" checked={way === value} onChange={() => setWay(value)} />
      <span>{label}<span className="hint">{hint}</span></span>
    </label>
  );
  const go = () => void onDelete(way === "soft" ? { soft: days * 86400000 } : { cascade: way === "all" ? true : refs.length ? "unset" : undefined }).then(onClose, (e) => setError(said(failure(e))));
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog krv-dialog" onKeyDown={(e) => e.key === "Escape" && onClose()} onSubmit={(e) => (e.preventDefault(), go())}>
        <strong>Delete {row.key.join(" / ")}?</strong>
        <span className="hint">{refs.length ? `Rows that refer to it: ${say(refs)}.` : "No row refers to it."}{needed.length > 0 && ` ${say(needed)} cannot be without it, so ${needed.reduce((n, r) => n + r.count, 0) === 1 ? "it goes" : "they go"} too, with what needs them.`}</span>
        {option("soft", <>Hide it for <input type="number" min={1} max={3650} value={days} onClick={() => setWay("soft")} onChange={(e) => setDays(Math.max(1, Number(e.target.value) || 1))} /> days</>, "It can be restored until then")}
        {option("unset", "Delete it for good", loose.length ? `${say(loose)} stay, without the reference` : "This cannot be undone")}
        {loose.length > 0 && option("all", "Delete it and every row that refers to it", say(refs))}
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary">Delete</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
