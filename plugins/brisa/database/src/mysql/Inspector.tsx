/** What is chosen in the diagram, with all its options. */
import type { ReactNode } from "react";
import { collationsOf, defaultText, keyField, links, rename, singular, sqlOf, tableById, tableSql, type Field, type Kind, type Model, type OnDelete, type Table } from "./model";
import type { Selected } from "./Canvas";

type Props = {
  model: Model;
  base: Model;
  maria: boolean;
  selected: Selected;
  onField: (table: string, field: Field) => void;
  onRename: (table: string, name: string) => void;
  onCollation: (table: string, collation: string) => void;
  onSelect: (s?: Selected) => void;
  onDelete: (s: Selected) => void;
  onMany: (table: string, field: string) => void;
  onFlip: (table: string, field: string) => void;
  onRows: (table: string) => void;
  onDuplicate: (table: string) => void;
};

const NAMES: [Kind, string][] = [["text", "Text"], ["long", "Long text"], ["integer", "Whole number"], ["big", "Big whole number"], ["decimal", "Exact decimal, as money"], ["real", "Decimal number"], ["boolean", "Yes or no"], ["date", "Date and time"], ["day", "Date"], ["choice", "One of a list"], ["ref", "Row of another table"], ["json", "JSON"], ["blob", "Bytes"]];
const Row = ({ label, children }: { label: string; children: ReactNode }) => <label className="kd-option"><span>{label}</span>{children}</label>;
/** Applied on leaving it or with Enter, so half a name changes nothing. */
const Text = ({ value, label, onDone, mono, empty, placeholder }: { value: string; label: string; onDone: (v: string) => void; mono?: boolean; /** It can be. */ empty?: boolean; placeholder?: string }) => (
  <input key={value} aria-label={label} className={mono ? "mono" : undefined} spellCheck={false} placeholder={placeholder} defaultValue={value} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={(e) => { const v = e.currentTarget.value.trim(); if ((v || empty) && v !== value) onDone(v); else e.currentTarget.value = value; }} />
);

export function Inspector(p: Props) {
  const table = tableById(p.model, p.selected.table);
  const f = table?.fields.find((x) => x.id === p.selected.field);
  if (!table) return null;
  return (
    <aside className="kd-side">
      <div className="db-bar">
        <b className="db-cut">{f ? `${table.name}.${f.name}` : table.name}</b>
        <span className="db-gap" />
        <button onClick={() => p.onSelect(f ? { table: table.id } : undefined)}>{f ? "Table" : "Close"}</button>
      </div>
      <div className="kd-options">{f ? <FieldPart {...p} table={table} f={f} /> : <TablePart {...p} table={table} />}</div>
    </aside>
  );
}

const DELETED: Record<OnDelete, string> = { CASCADE: "deleted too", "SET NULL": "kept, without it", "": "in the way of the delete", RESTRICT: "in the way of the delete" };

function TablePart({ model, base, maria, table, onRename, onCollation, onSelect, onDelete, onRows, onDuplicate }: Props & { table: Table }) {
  const applied = !!tableById(base, table.id), text = tableSql(model, table);
  const collations = collationsOf(maria);
  const out = links(model).filter((l) => l.from.id === table.id), into = links(model).filter((l) => l.to.id === table.id);
  return (
    <>
      <Row label="Name"><Text label="Name" value={table.name} onDone={(name) => onRename(table.id, name.replace(/\W+/g, "_"))} /></Row>
      <Row label="Text">
        <select value={table.collation} title={table.collation} onChange={(e) => onCollation(table.id, e.target.value)}>
          {!(table.collation in collations) && <option>{table.collation}</option>}
          {Object.entries(collations).map(([name, about]) => <option key={name} value={name}>{about}</option>)}
        </select>
      </Row>
      <p className="hint">Which texts are the same, in searches and unique columns.</p>
      {(out.length > 0 || into.length > 0) && <h4>Relations</h4>}
      {out.map((l) => <button key={l.field.id} className="krv-link" onClick={() => onSelect({ table: table.id, field: l.field.id })}>{l.field.optional ? "May have" : "Has"} one of {l.to.name} <span className="hint">by {l.field.name}</span></button>)}
      {into.map((l) => <button key={l.field.id} className="krv-link" onClick={() => onSelect({ table: l.from.id, field: l.field.id })}>{l.field.index === "unique" ? "Has up to one of" : "Has many of"} {l.from.name} <span className="hint">by {l.from.name}.{l.field.name}</span></button>)}
      <h4>SQL</h4>
      <pre className="sl-sql">{text}</pre>
      <div className="db-buttons krv-end">
        {applied && <button onClick={() => onRows(table.id)}>Show Rows</button>}
        <button onClick={() => void navigator.clipboard.writeText(text)}>Copy SQL</button>
        <button onClick={() => onDuplicate(table.id)}>Duplicate</button>
        <button onClick={() => onDelete({ table: table.id })}>Delete</button>
      </div>
    </>
  );
}

function FieldPart({ model, base, table, f, onField, onDelete, onMany, onFlip }: Props & { table: Table; f: Field }) {
  const set = (part: Partial<Field>) => onField(table.id, { ...f, ...part });
  const to = tableById(model, f.ref), applied = !!tableById(base, table.id), isNew = !tableById(base, table.id)?.fields.some((x) => x.id === f.id);
  const only = keyField(table) === f;
  const mine = singular(table.name), theirs = to ? singular(to.name) : "";
  const setKind = (kind: Kind) => set({
    kind, declared: undefined, size: undefined, touch: undefined, extra: undefined, collation: undefined, onUpdate: undefined, default: undefined, check: undefined,
    ...(["long", "json", "blob"].includes(kind) && { index: "" }),
    ref: kind === "ref" ? model.find((t) => t.id !== table.id && keyField(t))?.id ?? table.id : undefined,
    onDelete: kind === "ref" ? (f.optional ? "SET NULL" : "CASCADE") : "",
    options: kind === "choice" ? f.options ?? ["one", "two"] : undefined,
    ...(kind === "ref" && !f.key && { index: f.index || "index" }),
  });
  return (
    <>
      <Row label="Name"><Text label="Name" value={f.name} onDone={(name) => onField(table.id, rename(f, name.replace(/\W+/g, "_")))} /></Row>
      <Row label="Type">
        <select disabled={f.key && applied} value={f.kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {NAMES.map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
        </select>
      </Row>
      {only && f.auto && <p className="hint">The key of each row. MySQL gives the next number when it is left empty.</p>}
      {f.extra && <p className="hint">MySQL works it out: {f.extra.replace(/^GENERATED ALWAYS AS /, "")}</p>}
      {f.declared && f.kind !== "ref" && <p className="hint">Its type is {f.declared}, and stays unless you choose another one.</p>}
      {f.kind === "text" && !f.declared && <Row label="Up to"><Text label="Up to" value={f.size ?? "255"} onDone={(v) => { const n = Math.min(16000, Math.max(1, Number(v.replace(/\D/g, "")) || 255)); set({ size: String(n), declared: undefined }); }} /></Row>}
      {f.kind === "decimal" && <Row label="Digits"><Text label="Digits" value={f.size ?? "10,2"} onDone={(v) => { const [, a, b = "0"] = /^(\d+)(?:\D+(\d+))?$/.exec(v) ?? []; if (a) set({ size: `${Math.min(65, Math.max(1, Number(a)))},${Math.min(30, Number(a), Number(b))}` }); }} /></Row>}
      {f.kind === "decimal" && <p className="hint">In all, and after the point.</p>}
      {f.kind === "choice" && <Row label="Choices"><Text label="Choices" value={f.options!.join(", ")} onDone={(v) => set({ options: [...new Set(v.split(",").map((s) => s.trim()).filter(Boolean))] })} /></Row>}
      {f.kind === "ref" && to && (
        <>
          <Row label="Table"><select value={f.ref} onChange={(e) => set({ ref: e.target.value })}>{model.filter((t) => keyField(t)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Row>
          <Row label="Relation">
            <select value={f.index === "unique" || only ? "one" : "many"} disabled={f.key} onChange={(e) => (e.target.value === "both" ? onMany(table.id, f.id) : e.target.value === "flip" ? onFlip(table.id, f.id) : set({ index: e.target.value === "one" ? "unique" : "index" }))}>
              <option value="many">Many {table.name} for each {theirs}</option>
              <option value="one">One {mine} for each {theirs}</option>
              {isNew && <><option value="flip">Many {to.name} for each {mine}</option><option value="both">Many of both, with a table between</option></>}
            </select>
          </Row>
        </>
      )}
      {!f.key && <label className="db-check kd-check"><input type="checkbox" checked={f.optional} onChange={(e) => set({ optional: e.target.checked, ...(f.kind === "ref" && { onDelete: e.target.checked ? "SET NULL" : f.onDelete === "SET NULL" ? "CASCADE" : f.onDelete }) })} /> Can be left empty</label>}
      {f.kind === "ref" && to && (
        <>
          <Row label="On delete">
            <select value={f.onDelete === "" ? "RESTRICT" : f.onDelete} onChange={(e) => set({ onDelete: e.target.value as OnDelete })}>
              <option value="CASCADE">Delete these too</option>
              {f.optional && <option value="SET NULL">Leave this empty</option>}
              <option value="RESTRICT">Do not allow it</option>
            </select>
          </Row>
          <p className="hint">When a {theirs} is deleted, its {table.name} are {DELETED[f.onDelete]}.</p>
        </>
      )}
      {!f.key && f.kind !== "ref" && !f.extra && (
        <>
          <Row label="Default"><Text empty label="Default" placeholder="None" value={defaultText(f)} onDone={(v) => set({ default: v === "" ? undefined : sqlOf(model, f, v) })} /></Row>
          {!["choice", "boolean", "json", "blob", "date", "day"].includes(f.kind) && <Row label="Only if"><Text empty mono label="Only if" placeholder={f.kind === "text" ? `${f.name} <> ''` : `${f.name} >= 0`} value={f.check ?? ""} onDone={(v) => set({ check: v || undefined })} /></Row>}
          {f.kind === "date" && <label className="db-check kd-check"><input type="checkbox" checked={!!f.touch} onChange={(e) => set({ touch: e.target.checked || undefined })} /> Set again on each change of the row</label>}
          {!["long", "json", "blob"].includes(f.kind) && <Row label="Search">
            <select value={f.index} onChange={(e) => set({ index: e.target.value as Field["index"] })}><option value="">No index</option><option value="index">Fast, with an index</option><option value="unique">Fast, and never twice the same</option></select>
          </Row>}
        </>
      )}
      <Row label="Comment"><Text empty label="Comment" placeholder="None" value={f.comment ?? ""} onDone={(v) => set({ comment: v || undefined })} /></Row>
      {!only && !(f.key && applied) && <div className="db-buttons krv-end"><button onClick={() => onDelete({ table: table.id, field: f.id })}>{f.kind === "ref" ? "Delete Relation" : "Delete Column"}</button></div>}
    </>
  );
}
