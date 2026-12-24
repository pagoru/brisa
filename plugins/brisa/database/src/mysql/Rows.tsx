/** The rows of a table or a view, and one of them as a form. */
import { useEffect, useMemo, useRef, useState } from "react";
import { dbForget, dbPageText, dbRelease, type Cell, type Rows } from "@brisa/parts/database/api";
import { changes, counted, edited, type Edit, type Edits } from "../edits";
import { failure, orderBy, said } from "@brisa/parts/database/format";
import { Grid } from "../Grid";
import { SqlField } from "../SqlField";
import { ask } from "../store";
import { changed, connectionOf, myDelete, myHold, myInsert, myRows, mySave, plainOf, type MyPage, type MyProject, type MyRows, type MyTableInfo } from "./api";
import { literalText, mysql } from "./language";
import { useSure } from "./sure";
import { fail } from "./use";
import { DeleteDialog, NewRow, RowPanel } from "./RowPanel";

type Props = {
  id: string;
  name: string;
  project: MyProject;
  table: MyTableInfo;
  tables: MyTableInfo[];
  where: string;
  onTable: (name: string, where: string) => void;
  onRow: (key?: string, values?: Record<string, unknown>) => void;
  /** The same as a query. */
  onCode: (text: string) => void;
};

export function RowsTab({ id, name, project, table, tables, where: given, onTable, onRow, onCode }: Props) {
  const [page, setPage] = useState<MyPage>({ table: table.name, where: given, order: "", offset: 0 });
  const [where, setWhere] = useState(given);
  const [found, setFound] = useState<{ page: MyPage; value: MyRows }>();
  const [edits, setEdits] = useState<Edits>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [side, setSide] = useState<{ key: string } | "new">();
  const [deleting, setDeleting] = useState<string>();
  const turn = useRef(0);
  const connection = connectionOf(id);
  const sure = useSure();

  const read = async () => {
    const mine = ++turn.current;
    setBusy(true);
    try {
      const value = await ask(connection, myRows(id, name, page));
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

  useEffect(() => () => { void dbRelease(connection, name).catch(() => {}); void dbForget(connection, name).catch(() => {}); }, []);

  const go = (part: Partial<MyPage>) => setPage({ ...page, where, offset: 0, ...part });
  const fixed = project.options.readOnly ? "Read only, by its Settings." : project.migrations.some((m) => m.at === null) ? "Read only until the migrations ran." : found?.value.fixed ?? null, locked = !found || !!fixed;
  const rows = useMemo<Rows | undefined>(() => found && {
    ...found.value,
    columns: found.value.columns.map((c) => { const f = table.fields.find((f) => f.name === c.name); return { ...c, editable: c.editable && !f?.key, hint: f?.ref ? `→ ${f.ref.table}` : undefined }; }),
  }, [found, table]);
  const list = rows?.rows ?? [], keys = rows?.keys ?? [];
  const valuesOf = (i: number): Record<string, Cell> => Object.fromEntries(rows!.columns.map((c, n) => [c.name, list[i][n]]));
  const sideAt = side && side !== "new" ? keys.indexOf(side.key) : -1;
  const sideRow = useMemo(() => (sideAt < 0 ? undefined : { key: keys[sideAt], at: sideAt, values: valuesOf(sideAt) }), [sideAt, rows]);
  useEffect(() => onRow(sideRow?.key, sideRow?.values), [sideRow?.key, found]);
  const dirty = Object.keys(edits).length > 0;
  const change = (row: string, column: string, old: Cell, edit?: Edit) => setEdits((all) => edited(all, row, column, old, edit));
  const save = async () => {
    if (!await sure({ text: `Save ${counted(edits)} of ${table.name}?`, ok: "Save" })) return;
    try {
      // In one transaction. Each checks that no one else changed it since it was held.
      await ask(connection, mySave(id, name, changes(edits)));
      setEdits({});
      changed(id);
    } catch (e) {
      setError(said(failure(e)));
    }
  };
  const discard = () => { setEdits({}); setError(""); void dbRelease(connection, name).catch(() => {}); };
  /** The rows by their key, as `delete` and the menu ask for one. */
  const titleOf = (key: string) => { const i = keys.indexOf(key); return i < 0 ? "" : table.fields.filter((f) => f.key).map((f) => plainOf(valuesOf(i)[f.name])).join(" / "); };
  const language = useMemo(() => mysql(() => tables, table.name), [tables, table.name]);
  const count = list.length, from = found?.page.offset ?? 0;
  const bar = (
    <>
      <button disabled={busy || from === 0} onClick={() => setPage({ ...page, offset: Math.max(0, from - 200) })}>Previous</button>
      <button disabled={busy || !found?.value.more} onClick={() => setPage({ ...page, offset: from + count })}>Next</button>
      {!table.view && <button disabled={locked} onClick={() => setSide("new")}>New Row</button>}
      <span className="hint">{count > 0 && `${from + 1}–${from + count}, `}{found && `${found.value.took} ms`}{found?.value.how && `, ${found.value.how}`}</span>
      <span className="db-gap" />
      {dirty
        ? <><span className="hint">{counted(edits)}</span><button onClick={discard}>Discard</button><button className="main" onClick={() => void save()}>Save Changes</button></>
        : fixed && <span className="hint db-cut">{fixed}</span>}
    </>
  );
  return (
    <>
      <form className="db-bar" onSubmit={(e) => (e.preventDefault(), go({}))}>
        <code className="hint">where</code>
        <SqlField label="where" hint={(() => { const f = table.fields.find((f) => f.options && f.plain === "option") ?? table.fields.find((f) => !f.key && f.plain === "number"); return f ? `As ${f.options ? literalText(f.name, f.options[0]) : `${f.name} > 10`}` : "As name LIKE 'A%'"; })()} value={where} language={language} onChange={setWhere} onEnter={() => go({})} />
        <button>{where === page.where ? "Reload" : "Apply"}</button>
        <button type="button" title="The same as a query, to go on from there" disabled={!found} onClick={() => void dbPageText(connection, { schema: project.database, table: table.name, filter: page.where, order: page.order, offset: page.offset }).then(onCode, fail)}>To Query</button>
      </form>
      {error && <div className="db-error">{error}</div>}
      <div className="krv-split">
        {rows
          ? (
            <Grid
              id={connection}
              name={name}
              rows={rows}
              page={found!.page}
              first={from}
              order={found!.page.order}
              onOrder={(column, descending) => go({ order: column ? orderBy(column, !!descending) : "" })}
              bar={bar}
              onCursor={(i) => i !== undefined && keys[i] && !table.view && side !== "new" && setSide({ key: keys[i] })}
              more={(i, column) => {
                const field = table.fields.find((f) => f.name === rows.columns[column].name), cell = list[i][column], value = plainOf(cell);
                if (!field) return [];
                return [
                  ...(value !== null && typeof cell === "string" ? [{ label: "Only Rows with This Value", run: () => { const w = literalText(field.name, value, field.plain === "number"); setWhere(w); go({ where: w }); } }] : []),
                  ...(field.ref && value !== null ? [{ label: `Open in ${field.ref.table}`, run: () => onTable(field.ref!.table, literalText(field.ref!.field, value)) }] : []),
                  ...(table.view ? [] : [{ label: "Delete Row…", disabled: locked || !keys[i], run: () => setDeleting(keys[i]) }]),
                ];
              }}
              editing={locked ? undefined : { edits, hold: (row) => ask(connection, myHold(id, name, row)), change, typing: () => {} }}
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
              const key = await ask(connection, myInsert(id, table.name, cells));
              changed(id);
              setSide(key ? { key } : undefined);
            }}
          />
        )}
        {sideRow && (
          <RowPanel
            key={sideRow.key}
            id={id}
            name={name}
            title={titleOf(sideRow.key)}
            table={table}
            row={sideRow}
            edits={edits[sideRow.key]}
            locked={locked}
            onChange={(f, text, before) => { const { key, values } = sideRow; void (async () => { if (!edits[key]) await ask(connection, myHold(id, name, key)); change(key, f.name, values[f.name], { value: text, ...(before !== undefined && { before }) }); })().catch((e) => setError(said(failure(e)))); }}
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
          title={titleOf(deleting)}
          onClose={() => setDeleting(undefined)}
          onDelete={async () => {
            if (!await sure({ text: `Delete a row of ${table.name}?`, ok: "Delete" })) return;
            await ask(connection, myDelete(id, table.name, deleting));
            setEdits(({ [deleting]: _, ...rest }) => rest);
            changed(id);
          }}
        />
      )}
    </>
  );
}
