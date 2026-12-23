/** A table of Deno KRV: its rows, one of them as a form, and its structure. */
import { javascript, javascriptLanguage } from "@codemirror/lang-javascript";
import type { DockviewApi, DockviewPanelApi } from "dockview-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useProject } from "../../project";
import type { Connection, Rows } from "../api";
import { newQuery, openTable, type TableParams } from "../cards";
import { counted, edited, type Edits } from "../edits";
import { failure, said } from "../format";
import { Grid } from "../Grid";
import { SqlField } from "../SqlField";
import { ask } from "../store";
import { cellOf, changed, krvDelete, krvInsert, krvRestore, krvRows, krvSave, krvTables, literalOf, STORED, whereOf, type KrvPage, type KrvRowData, type KrvRows, type KrvTableInfo } from "./api";
import { fail as tell, useKrv } from "./KrvTree";
import { DeleteDialog, keys, NewRow, RowPanel } from "./RowPanel";
import "./krv.css";

type Props = { api: DockviewPanelApi; containerApi: DockviewApi; connection: Connection; params: TableParams };

export function KrvTable({ api, containerApi, connection, params }: Props) {
  const { openFile, root } = useProject();
  const [tab, setTab] = useState<"rows" | "structure">("rows");
  const { value: tables, error } = useKrv(connection.id, () => krvTables(connection.id));
  for (const t of tables ?? []) keys[t.name] = t.fields.find((f) => f.key)?.name ?? t.fields.find((f) => f.ref)?.name ?? "id";
  const table = tables?.find((t) => t.name === params.table);
  if (error) return <div className="database"><div className="db-error">{error}</div></div>;
  if (!table) return <div className="database"><div className="db-note">{tables ? "This table is no longer defined." : "Reading…"}</div></div>;
  const tabs = { rows: "Rows", structure: "Structure" };
  return (
    <div className="database">
      <div className="db-bar" role="tablist">
        {Object.entries(tabs).map(([name, label]) => <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name as "rows")}>{label}</button>)}
        <button title={connection.krv!.file} onClick={() => openFile(`${root}/${connection.krv!.file}`)}>Definition</button>
        <span className="db-gap" />
        <span className="hint">{table.name} on {connection.name}</span>
      </div>
      <div className="db-part" hidden={tab !== "rows"}>
        <RowsTab key={params.where ?? ""} name={api.id} connection={connection} table={table} where={params.where ?? ""} dock={containerApi} />
      </div>
      {tab === "structure" && <Structure table={table} onTable={(name) => openTable(containerApi, connection, "", name)} />}
    </div>
  );
}

type RowsProps = { name: string; connection: Connection; table: KrvTableInfo; where: string; dock: DockviewApi; /** Instead of a card of its own. */ onTable?: (name: string, where: string) => void; onRow?: (row?: KrvRowData) => void };

export function RowsTab({ name, connection, table, where: given, dock, onTable, onRow }: RowsProps) {
  const { id } = connection;
  const [page, setPage] = useState<KrvPage>({ table: table.name, where: given, filter: "", reverse: true, deleted: false, offset: 0 });
  const [where, setWhere] = useState(given);
  const [filter, setFilter] = useState("");
  const [found, setFound] = useState<{ page: KrvPage; value: KrvRows }>();
  const [edits, setEdits] = useState<Edits>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [side, setSide] = useState<{ key: string } | "new">();
  const [deleting, setDeleting] = useState<number>();
  const turn = useRef(0);

  const read = async () => {
    const mine = ++turn.current;
    setBusy(true);
    try {
      const value = await ask(id, krvRows(id, page));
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
    addEventListener("brisa:krv", hear);
    return () => removeEventListener("brisa:krv", hear);
  }, [page]);

  const go = (part: Partial<KrvPage>) => setPage({ ...page, where, filter, offset: 0, ...part });
  const list = found?.value.rows ?? [];
  const locked = !!found?.value.fixed;
  const names = table.fields.filter((f) => f.name !== "expireAt" || list.some((r) => r.values.expireAt !== undefined));
  const rows = useMemo<Rows | undefined>(() => found && {
    columns: names.map((f) => ({ name: f.name, number: f.plain === "number", editable: !f.key && !f.fixed && !f.ref && !/[*#]/.test(f.stored), hint: f.stored ? STORED[f.stored] : f.ref ? `→ ${f.ref}` : undefined })),
    rows: list.map((r) => names.map((f) => cellOf(r.values[f.name], f.plain))),
    keys: list.map((r) => JSON.stringify(r.key)),
    more: found.value.more, affected: null, took: found.value.took, fixed: found.value.fixed,
  }, [found, table]);

  const isGone = (i: number) => list[i]?.values.deletedAt !== undefined;
  const sideRow = side && side !== "new" ? list.find((r) => JSON.stringify(r.key) === side.key) : undefined;
  useEffect(() => onRow?.(sideRow), [sideRow && JSON.stringify(sideRow.key), sideRow?.version]);
  const dirty = Object.keys(edits).length > 0;
  const save = async () => {
    try {
      // In one commit for each row. Each checks that no one else changed it since it was read.
      const changes = Object.entries(edits).map(([key, cells]) => ({ key: JSON.parse(key), version: list.find((r) => JSON.stringify(r.key) === key)?.version ?? "", cells: Object.fromEntries(Object.entries(cells).map(([n, e]) => [n, e.value])) }));
      await ask(id, krvSave(id, table.name, changes));
      setEdits({});
      changed(id);
    } catch (e) {
      setError(said(failure(e)));
    }
  };
  const show = (name: string, where = "") => onTable ? onTable(name, where) : openTable(dock, connection, "", name, where);
  const restore = (i: number) => void krvRestore(id, list[i].key).then(() => changed(id), tell);
  const query = () => {
    const options = [where.trim() && `where: ${where.trim()}`, filter.trim() && `filter: ${filter.trim()}`, page.reverse && "reverse: true", page.deleted && "deleted: true", "limit: 100"].filter(Boolean);
    void newQuery(dock, id, "", table.name, `await db.list(${literalOf(table.name)}, { ${options.join(", ")} });\n`).catch(tell);
  };

  const language = useMemo(() => [
    javascript({ typescript: false }),
    javascriptLanguage.data.of({
      autocomplete: (c: import("@codemirror/autocomplete").CompletionContext) => {
        const value = c.matchBefore(/(\w+):\s*"?[\w ]*$/);
        const field = value && table.fields.find((f) => f.name === /^\w+/.exec(value.text)![0]);
        if (field?.options) return { from: value!.from + /^\w+:\s*/.exec(value!.text)![0].length, options: field.options.map((o) => ({ label: field.plain === "option" ? JSON.stringify(o) : o, type: "constant" })) };
        const word = c.matchBefore(/\w*$/);
        if (!word || (!word.text && !c.explicit)) return null;
        return { from: word.from, options: table.fields.map((f) => ({ label: f.name, type: "property", detail: f.type.length > 24 ? undefined : f.type, apply: /[{,]\s*$/.test(c.state.sliceDoc(0, word.from)) ? `${f.name}: ` : f.name })) };
      },
    }),
  ], [table.name]);

  const single = !table.key.some((p) => p.startsWith("{"));
  const count = list.length;
  const from = found?.page.offset ?? 0;
  const bar = (
    <>
      {!single && (
        <>
          <button disabled={busy || from === 0} onClick={() => setPage({ ...page, offset: Math.max(0, from - 100) })}>Previous</button>
          <button disabled={busy || !found?.value.more} onClick={() => setPage({ ...page, offset: from + count })}>Next</button>
          <button disabled={locked} onClick={() => setSide("new")}>New Row</button>
          <span className="hint">{count > 0 && `${from + 1}–${from + count}, `}{found && `${found.value.took} ms`}{found?.value.how && `, ${found.value.how}`}</span>
        </>
      )}
      <span className="db-gap" />
      {dirty
        ? <><span className="hint">{counted(edits)}</span><button onClick={() => (setEdits({}), setError(""))}>Discard</button><button className="main" onClick={() => void save()}>Save Changes</button></>
        : locked && <span className="hint db-cut">{found!.value.fixed}</span>}
    </>
  );
  return (
    <>
      {!single && (
        <form className="db-bar" onSubmit={(e) => (e.preventDefault(), go({}))}>
          <code className="hint">where</code>
          <SqlField label="where" hint={'As { status: "paid" }'} file="where.js" value={where} language={language} onChange={setWhere} onEnter={() => go({})} />
          <code className="hint">filter</code>
          <SqlField label="filter" hint="As (row) => row.total > 50" file="where.js" value={filter} language={language} onChange={setFilter} onEnter={() => go({})} />
          <label className="db-live"><input type="checkbox" checked={page.reverse} onChange={(e) => go({ reverse: e.target.checked })} /> Newest first</label>
          <label className="db-live"><input type="checkbox" checked={page.deleted} onChange={(e) => go({ deleted: e.target.checked })} /> Deleted{table.deleted > 0 && ` (${table.deleted})`}</label>
          <button>{where === page.where && filter === page.filter ? "Reload" : "Apply"}</button>
          <button type="button" title="The same as a query, to go on from there" onClick={query}>To Query</button>
        </form>
      )}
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
              bar={bar}
              empty="undefined"
              mark={(i) => (isGone(i) ? "krv-gone" : "")}
              onCursor={(i) => i !== undefined && list[i] && side !== "new" && setSide({ key: rows.keys[i] })}
              more={(i, column) => {
                const field = names[column], value = list[i].values[field.name];
                return [
                  ...(field.ref && value !== undefined ? [{ label: `Open in ${field.ref}`, run: () => show(field.ref!, whereOf(keys[field.ref!], String(value))) }] : []),
                  ...(isGone(i) ? [{ label: "Restore Row", disabled: locked, run: () => restore(i) }] : [{ label: "Delete Row…", disabled: locked, run: () => setDeleting(i) }]),
                ];
              }}
              editing={locked ? undefined : { edits, hold: async (key) => { if (isGone(rows.keys.indexOf(key))) throw new Error("Restore this row first."); }, change: (row, column, old, edit) => setEdits((all) => edited(all, row, column, old, edit)), typing: () => {} }}
            />
          )
          : <div className="db-grid" />}
        {side === "new" && (
          <NewRow
            id={id}
            table={table}
            onClose={() => setSide(undefined)}
            onInsert={async (cells) => {
              const key = await ask(id, krvInsert(id, table.name, cells));
              changed(id);
              setSide({ key: JSON.stringify(key) });
            }}
          />
        )}
        {sideRow && (
          <RowPanel
            id={id}
            name={name}
            table={table}
            row={sideRow}
            edits={edits[JSON.stringify(sideRow.key)]}
            locked={locked}
            onChange={(f, text) => setEdits((all) => edited(all, JSON.stringify(sideRow.key), f.name, cellOf(sideRow.values[f.name], f.plain), { value: text }))}
            onTable={show}
            onDelete={() => setDeleting(list.indexOf(sideRow))}
            onRestore={() => restore(list.indexOf(sideRow))}
            onClose={() => setSide(undefined)}
          />
        )}
      </div>
      {deleting !== undefined && list[deleting] && (
        <DeleteDialog
          id={id}
          table={table}
          row={list[deleting]}
          onClose={() => setDeleting(undefined)}
          onDelete={async (options) => {
            const { key } = list[deleting];
            await ask(id, krvDelete({ id, key, options }));
            setEdits(({ [JSON.stringify(key)]: _, ...rest }) => rest);
            changed(id);
          }}
        />
      )}
    </>
  );
}

function Structure({ table, onTable }: { table: KrvTableInfo; onTable: (name: string) => void }) {
  return (
    <div className="db-scroll db-structure">
      <h4>Key</h4>
      <code>{table.key.join(" / ")}</code>
      <h4>Fields</h4>
      <table>
        <thead><tr><th>Name</th><th>Type</th><th>Optional</th><th>Stored</th><th>Refers to</th></tr></thead>
        <tbody>
          {table.fields.map((f) => (
            <tr key={f.name}>
              <td>{f.key ? <b title="Part of the key">{f.name}</b> : f.name}</td>
              <td>{f.type}</td>
              <td>{f.optional ? "yes" : "no"}</td>
              <td>{f.stored ? `${STORED[f.stored]} (${f.stored})` : f.fixed ? "by deno-krv" : ""}</td>
              <td>{f.ref && <button className="krv-link" onClick={() => onTable(f.ref!)}>{f.ref}</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4>Indexes</h4>
      {!table.indexes.length ? <div className="db-note">None.</div> : (
        <table>
          <thead><tr><th>Name</th><th>Fields</th><th>Unique</th><th>Using</th></tr></thead>
          <tbody>{table.indexes.map((i) => <tr key={i.name}><td>{i.name}</td><td>{i.fields.join(", ")}</td><td>{i.unique ? "yes" : "no"}</td><td>{i.using && `${STORED[i.using]} (${i.using})`}</td></tr>)}</tbody>
        </table>
      )}
      <h4>Used by</h4>
      {!table.incoming.length ? <div className="db-note">None.</div> : (
        <table>
          <thead><tr><th>Table</th><th>Field</th><th>When its row here is deleted</th></tr></thead>
          <tbody>
            {table.incoming.map((i) => (
              <tr key={i.table + i.field}>
                <td><button className="krv-link" onClick={() => onTable(i.table)}>{i.table}</button></td>
                <td>{i.field}</td>
                <td>{i.unset ? `Can stay, with ${i.unset}` : "Has to be deleted too"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
