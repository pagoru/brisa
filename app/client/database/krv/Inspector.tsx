/** What is chosen in the diagram, with all its options. */
import type { ReactNode } from "react";
import { keyField, links, singular, tableById, type Field, type Kind, type Model, type Table } from "../../../core/krv/model";
import type { Selected } from "./Canvas";

type Props = {
  model: Model;
  base: Model;
  selected: Selected;
  validators: string[];
  onField: (table: string, field: Field) => void;
  onRename: (table: string, name: string) => void;
  onSelect: (s?: Selected) => void;
  onDelete: (s: Selected) => void;
  onKey: (table: string, on: boolean) => void;
  onMany: (table: string, field: string) => void;
  onFlip: (table: string, field: string) => void;
  onRows: (table: string) => void;
  onDuplicate: (table: string) => void;
};

const NAMES: [Kind, string][] = [["string", "Text"], ["number", "Number"], ["boolean", "Yes or no"], ["date", "Date"], ["choice", "One of a list"], ["ref", "Row of another table"], ["object", "Object"], ["bigint", "Big number"], ["unknown", "Anything"]];
const Row = ({ label, children }: { label: string; children: ReactNode }) => <label className="kd-option"><span>{label}</span>{children}</label>;
/** Applied on leaving it or with Enter, so half a name changes nothing. */
const Text = ({ value, label, onDone, mono }: { value: string; label: string; onDone: (v: string) => void; mono?: boolean }) => (
  <input key={value} aria-label={label} className={mono ? "mono" : undefined} spellCheck={false} defaultValue={value} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v && v !== value) onDone(v); else e.currentTarget.value = value; }} />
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

function TablePart({ model, base, table, onRename, onSelect, onDelete, onKey, onRows, onDuplicate }: Props & { table: Table }) {
  const key = keyField(table), applied = !!tableById(base, table.id);
  const out = links(model).filter((l) => l.from.id === table.id), into = links(model).filter((l) => l.to.id === table.id);
  return (
    <>
      {table.fixed && <p className="hint">{table.fixed}</p>}
      <Row label="Name"><Text label="Name" value={table.name} onDone={(name) => onRename(table.id, name.replace(/[^\w.$-]+/g, "_"))} /></Row>
      <Row label="Holds">
        <select disabled={applied} title={applied ? "This is fixed once a table has been applied" : undefined} value={key ? "many" : "one"} onChange={(e) => onKey(table.id, e.target.value === "many")}>
          <option value="many">Many rows, each with a key</option>
          <option value="one">One value, such as settings</option>
        </select>
      </Row>
      {(out.length > 0 || into.length > 0) && <h4>Relations</h4>}
      {out.map((l) => <button key={l.field.id} className="krv-link" onClick={() => onSelect({ table: table.id, field: l.field.id })}>{l.field.optional ? "May have" : "Has"} one of {l.to.name} <span className="hint">by {l.field.name}</span></button>)}
      {into.map((l) => <button key={l.field.id} className="krv-link" onClick={() => onSelect({ table: l.from.id, field: l.field.id })}>{l.field.index === "unique" ? "Has up to one of" : "Has many of"} {l.from.name} <span className="hint">by {l.from.name}.{l.field.name}</span></button>)}
      <div className="db-buttons krv-end">
        {applied && <button onClick={() => onRows(table.id)}>Show Rows</button>}
        <button onClick={() => onDuplicate(table.id)}>Duplicate</button>
        <button onClick={() => onDelete({ table: table.id })}>Delete</button>
      </div>
    </>
  );
}

function FieldPart({ model, base, table, f, validators, onField, onDelete, onMany, onFlip }: Props & { table: Table; f: Field }) {
  const set = (part: Partial<Field>) => onField(table.id, { ...f, ...part });
  const to = tableById(model, f.ref), applied = !!tableById(base, table.id);
  const only = f.key && table.fields.filter((x) => x.key).length === 1;
  const mine = singular(table.name), theirs = to ? singular(to.name) : "";
  const setKind = (value: string) => {
    if (value.startsWith("custom:")) return set({ kind: "custom", text: value.slice(7).replace(/\((.*)\)/, (_, args: string) => `(${args.split(",").map(() => "0").join(", ")})`), ref: undefined, options: undefined });
    const kind = value as Kind;
    set({ kind, ref: kind === "ref" ? model.find((t) => t.id !== table.id && keyField(t))?.id ?? table.id : undefined, options: kind === "choice" ? f.options ?? ["one", "two"] : undefined, text: kind === "object" ? "{ name: string }" : undefined, ...(kind === "ref" && { shape: "", stored: "" }) });
  };
  const custom = f.kind === "custom" ? validators.find((v) => v.split("(")[0] === f.text!.split("(")[0]) : undefined;
  return (
    <>
      <Row label="Name"><Text label="Name" value={f.name} onDone={(name) => set({ name: name.replace(/[^\w$]+/g, "") || f.name })} /></Row>
      {only && f.kind !== "ref" ? <p className="hint">The key of each row. It is generated when it is left empty.</p> : (
        <Row label="Type">
          <select disabled={f.key && applied} value={custom ? `custom:${custom}` : f.kind} onChange={(e) => setKind(e.target.value)}>
            {NAMES.map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
            {f.kind === "code" && <option value="code">As in the code</option>}
            <optgroup label="Of the project">{validators.map((v) => <option key={v} value={`custom:${v}`}>{v}</option>)}</optgroup>
          </select>
        </Row>
      )}
      {f.kind === "choice" && <Row label="Choices"><Text label="Choices" value={f.options!.join(", ")} onDone={(v) => set({ options: [...new Set(v.split(",").map((s) => s.trim()).filter(Boolean))] })} /></Row>}
      {f.kind === "code" && <Row label="Code"><Text mono label="Code" value={f.text!} onDone={(text) => set({ text })} /></Row>}
      {f.kind === "object" && <Row label="Fields"><Text mono label="Fields" value={f.text!} onDone={(text) => set({ text })} /></Row>}
      {custom?.includes("(") && <Row label="With"><Text mono label="With" value={f.text!} onDone={(text) => set({ text })} /></Row>}
      {f.kind === "ref" && to && (
        <>
          <Row label="Table"><select value={f.ref} onChange={(e) => set({ ref: e.target.value })}>{model.filter(keyField).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Row>
          <Row label="Relation">
            <select value={f.index === "unique" || only ? "one" : "many"} disabled={only} onChange={(e) => (e.target.value === "both" ? onMany(table.id, f.id) : e.target.value === "flip" ? onFlip(table.id, f.id) : set({ index: e.target.value === "one" ? "unique" : "" }))}>
              <option value="many">Many {table.name} for each {theirs}</option>
              <option value="one">One {mine} for each {theirs}</option>
              {!applied || !tableById(base, table.id)?.fields.some((x) => x.id === f.id) ? <><option value="flip">Many {to.name} for each {mine}</option><option value="both">Many of both, with a table between</option></> : null}
            </select>
          </Row>
        </>
      )}
      {!f.key && <label className="db-check kd-check"><input type="checkbox" checked={f.optional} onChange={(e) => set({ optional: e.target.checked })} /> Can be left empty</label>}
      {f.kind === "ref" && to && <p className="hint">{f.optional ? `When a ${theirs} is deleted, its ${table.name} can stay, with this empty.` : `When a ${theirs} is deleted, its ${table.name} are deleted too.`}</p>}
      {!f.key && f.kind !== "ref" && (
        <>
          <Row label="Holds">
            <select value={f.shape} onChange={(e) => set({ shape: e.target.value as Field["shape"], ...(e.target.value && { index: "" }) })}><option value="">One value</option><option value="[]">A list</option><option value="{}">Values by name</option></select>
          </Row>
          {!f.shape && (
            <>
              <Row label="Stored">
                <select value={f.stored} onChange={(e) => set({ stored: e.target.value, ...(e.target.value === "*" && { index: "" }) })}>
                  <option value="">As it is</option><option value="&">Encrypted</option><option value="*">As a password</option><option value="#">Hashed</option><option value="~">In lowercase</option>
                </select>
              </Row>
              {f.stored !== "*" && (
                <Row label="Search">
                  <select value={f.index} onChange={(e) => set({ index: e.target.value as Field["index"] })}><option value="">No index</option><option value="index">Fast, with an index</option><option value="unique">Fast, and never twice the same</option></select>
                </Row>
              )}
            </>
          )}
        </>
      )}
      {!only && !(f.key && applied) && <div className="db-buttons krv-end"><button onClick={() => onDelete({ table: table.id, field: f.id })}>{f.kind === "ref" ? "Delete Relation" : "Delete Field"}</button></div>}
    </>
  );
}
