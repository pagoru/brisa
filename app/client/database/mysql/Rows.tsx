/** The rows of a table or a view, and one of them as a form. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Rows } from "../api";
import { counted, edited, type Edits } from "../edits";
import { failure, orderBy, said } from "../format";
import { Grid } from "../Grid";
import { SqlField } from "../SqlField";
import { ask } from "../store";
import { changed, myDelete, myInsert, myRows, mySave, plainOf, type MyPage, type MyRows, type MyTableInfo } from "./api";
import { literalText, mysql } from "./language";
import { useSure } from "./sure";
import { DeleteDialog, NewRow, RowPanel } from "./RowPanel";

type Props = {
  id: string;
  name: string;
  table: MyTableInfo;
  tables: MyTableInfo[];
  where: string;
  onTable: (name: string, where: string) => void;
  onRow: (key?: string, values?: Record<string, unknown>) => void;
  /** The same as a query. */
  onCode: (text: string) => void;
};

export function RowsTab({ id, name, table, tables, where: given, onTable, onRow, onCode }: Props) {
  const [page, setPage] = useState<MyPage>({ table: table.name, where: given, order: "", offset: 0 });
  const [where, setWhere] = useState(given);
  const [found, setFound] = useState<{ page: MyPage; value: MyRows }>();
  const [edits, setEdits] = useState<Edits>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [side, setSide] = useState<{ key: string } | "new">();
  const [deleting, setDeleting] = useState<string>();
  const turn = useRef(0);
  const sure = useSure();

  const read = async () => {
    const mine = ++turn.current;
    setBusy(true);
    try {
      const value = await ask(id, myRows(id, page));
      if (mine === turn.current) setFound({ page, value }), setError("");
    } catch (e) {
      if (mine === turn.current) setError(said(failure(e)));
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  };
  useEffect(() => {
    void read();
    const hear = (e: Event) => (e as CustomEvent).detail === id && void read();
    addEventListener("brisa:mysql", hear);
    return () => removeEventListener("brisa:mysql", hear);
  }, [page, table]);

  const go = (part: Partial<MyPage>) => setPage({ ...page, where, offset: 0, ...part });
  const list = found?.value.rows ?? [], locked = !!found?.value.fixed;
  const rows = useMemo<Rows | undefined>(() => found && {
    columns: table.fields.map((f) => ({ name: f.name, number: f.plain === "number", editable: !f.key && f.plain !== "blob", hint: f.ref ? `→ ${f.ref.table}` : undefined })),
    rows: list.map((r) => table.fields.map((f) => r.values[f.name] ?? null)),
    keys: list.map((r) => r.key),
    more: found.value.more, affected: null, took: found.value.took, fixed: found.value.fixed,
  }, [found, table]);
  const sideRow = side && side !== "new" ? list.find((r) => r.key === side.key) : undefined;
  useEffect(() => onRow(sideRow?.key, sideRow?.values), [sideRow?.key, found]);
  const dirty = Object.keys(edits).length > 0;
  const save = async () => {
    if (!await sure({ text: `Save ${counted(edits)} of ${table.name}?`, ok: "Save" })) return;
    try {
      // In one transaction. Each checks that no one else changed it since it was read.
      await ask(id, mySave(id, table.name, Object.entries(edits).map(([key, cells]) => ({ key, cells: Object.entries(cells).map(([column, e]) => ({ column, value: e.value, before: list.find((r) => r.key === key)?.values[column] ?? null })) }))));
      setEdits({});
      changed(id);
    } catch (e) {
      setError(said(failure(e)));
    }
  };
  const language = useMemo(() => mysql(() => tables, table.name), [tables, table.name]);
  const count = list.length, from = found?.page.offset ?? 0;
  const bar = (
    <>
      <button disabled={busy || from === 0} onClick={() => setPage({ ...page, offset: Math.max(0, from - 100) })}>Previous</button>
      <button disabled={busy || !found?.value.more} onClick={() => setPage({ ...page, offset: from + count })}>Next</button>
      {!table.view && <button disabled={locked} onClick={() => setSide("new")}>New Row</button>}
      <span className="hint">{count > 0 && `${from + 1}–${from + count}, `}{found && `${found.value.took} ms`}{found?.value.how && `, ${found.value.how}`}</span>
      <span className="db-gap" />
      {dirty
        ? <><span className="hint">{counted(edits)}</span><button onClick={() => (setEdits({}), setError(""))}>Discard</button><button className="main" onClick={() => void save()}>Save Changes</button></>
        : locked && <span className="hint db-cut">{found!.value.fixed}</span>}
    </>
  );
  return (
    <>
      <form className="db-bar" onSubmit={(e) => (e.preventDefault(), go({}))}>
        <code className="hint">where</code>
        <SqlField label="where" hint={(() => { const f = table.fields.find((f) => f.options && f.plain === "option") ?? table.fields.find((f) => !f.key && f.plain === "number"); return f ? `As ${f.options ? literalText(f.name, f.options[0]) : `${f.name} > 10`}` : "As name LIKE 'A%'"; })()} value={where} language={language} onChange={setWhere} onEnter={() => go({})} />
        <button>{where === page.where ? "Reload" : "Apply"}</button>
        <button type="button" title="The same as a query, to go on from there" disabled={!found} onClick={() => onCode(found!.value.sql)}>To Query</button>
      </form>
      {error && <div className="db-error">{error}</div>}
      <div className="krv-split">
        {rows
          ? (
            <Grid
              id={id}
              name={name}
              rows={rows}
              page={found!.page}
              first={from}
              order={found!.page.order}
              onOrder={(column, descending) => go({ order: column ? orderBy(column, !!descending) : "" })}
              bar={bar}
              onCursor={(i) => i !== undefined && list[i] && !table.view && side !== "new" && setSide({ key: rows.keys[i] })}
              more={(i, column) => {
                const field = table.fields[column], value = plainOf(list[i].values[field.name]);
                return [
                  ...(value !== null ? [{ label: "Only Rows with This Value", run: () => { const w = literalText(field.name, value, field.plain === "number"); setWhere(w); go({ where: w }); } }] : []),
                  ...(field.ref && value !== null ? [{ label: `Open in ${field.ref.table}`, run: () => onTable(field.ref!.table, literalText(field.ref!.field, value)) }] : []),
                  ...(table.view ? [] : [{ label: "Delete Row…", disabled: locked, run: () => setDeleting(list[i].key) }]),
                ];
              }}
              editing={locked ? undefined : { edits, hold: async () => {}, change: (row, column, old, edit) => setEdits((all) => edited(all, row, column, old, edit)), typing: () => {} }}
            />
          )
          : <div className="db-grid" />}
        {side === "new" && (
          <NewRow
            id={id}
            table={table}
            onClose={() => setSide(undefined)}
            onInsert={async (cells) => {
              if (!await sure({ text: `Add a row to ${table.name}?`, ok: "Insert" })) return;
              const key = await ask(id, myInsert(id, table.name, cells));
              changed(id);
              setSide({ key });
            }}
          />
        )}
        {sideRow && (
          <RowPanel
            id={id}
            table={table}
            row={sideRow}
            edits={edits[sideRow.key]}
            locked={locked}
            onChange={(f, text) => setEdits((all) => edited(all, sideRow.key, f.name, sideRow.values[f.name], { value: text }))}
            onTable={onTable}
            onDelete={() => setDeleting(sideRow.key)}
            onClose={() => setSide(undefined)}
          />
        )}
      </div>
      {deleting !== undefined && (
        <DeleteDialog
          id={id}
          table={table}
          row={deleting}
          onClose={() => setDeleting(undefined)}
          onDelete={async () => {
            if (!await sure({ text: `Delete a row of ${table.name}?`, ok: "Delete" })) return;
            await ask(id, myDelete(id, table.name, deleting));
            setEdits(({ [deleting]: _, ...rest }) => rest);
            changed(id);
          }}
        />
      )}
    </>
  );
}
