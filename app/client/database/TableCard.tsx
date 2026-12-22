/** A table: its rows by page, its structure and the statement that creates it. */
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { createViewer } from "../editor/viewer";
import { useProject } from "../project";
import { dbCancel, dbForget, dbPage, dbTable, type Page, type Rows, type Table } from "./api";
import type { TableParams } from "./cards";
import { Connect } from "./Connect";
import { failure, nextOrder, said } from "./format";
import { Grid } from "./Grid";
import { ask, useDatabases } from "./store";
import "./database.css";

const TABS = { rows: "Rows", structure: "Structure", create: "Create Statement" };

export function TableCard({ api, params }: IDockviewPanelProps<TableParams>) {
  const { root } = useProject();
  const { connections, open, lost } = useDatabases(root);
  const [tab, setTab] = useState<keyof typeof TABS>("rows");
  const connection = connections?.find((c) => c.id === params.connection);
  if (!connections) return <div className="center">Reading the connections…</div>;
  if (!connection) return <div className="center">The connection of this table was removed.</div>;
  if (!open.has(connection.id)) return <div className="center"><Connect root={root} connection={connection} lost={lost[connection.id]} /></div>;
  return (
    <div className="database">
      <div className="db-bar" role="tablist">
        {Object.entries(TABS).map(([name, label]) => (
          <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name as keyof typeof TABS)}>{label}</button>
        ))}
        <span className="db-gap" />
        <span className="hint">{params.schema}.{params.table} on {connection.name}</span>
      </div>
      {/* Kept while the others are shown, with its place. */}
      <div className="db-part" hidden={tab !== "rows"}><RowsTab name={api.id} params={params} /></div>
      {tab !== "rows" && <Structure params={params} create={tab === "create"} />}
    </div>
  );
}

function RowsTab({ name, params: { connection: id, schema, table } }: { name: string; params: TableParams }) {
  const [page, setPage] = useState<Page>({ schema, table, filter: "", order: null, offset: 0 });
  const [filter, setFilter] = useState("");
  const [rows, setRows] = useState<{ page: Page; value: Rows }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let gone = false;
    setBusy(true);
    setError("");
    ask(id, dbPage(id, name, page)).then(
      (value) => !gone && setRows({ page, value }),
      (e) => !gone && setError(said(failure(e))),
    ).finally(() => !gone && setBusy(false));
    return () => void (gone = true);
  }, [page]);
  useEffect(() => () => void dbForget(id, name).catch(() => {}), []);

  /** What is still being read is no longer wanted, and the new page would wait for it. */
  const go = async (part: Partial<Page>) => {
    if (busy) await dbCancel(id, "browse").catch(() => {});
    setPage({ ...page, offset: 0, ...part });
  };
  const count = rows?.value.rows.length ?? 0;
  const from = rows?.page.offset ?? 0;
  return (
    <>
      <form className="db-bar" onSubmit={(e) => (e.preventDefault(), void go({ filter }))}>
        <code className="hint">WHERE</code>
        <input className="db-where" spellCheck={false} value={filter} placeholder="A condition, as id > 100" onChange={(e) => setFilter(e.target.value)} />
        <button>{filter === page.filter ? "Reload" : "Apply"}</button>
        {busy && <button type="button" onClick={() => void dbCancel(id, "browse").catch((e) => setError(said(failure(e))))}>Cancel</button>}
      </form>
      {error && <div className="db-error">{error}</div>}
      {rows ? <Grid id={id} name={name} rows={rows.value} first={from} order={page.order} onOrder={(column) => void go({ order: nextOrder(page.order, column) })} /> : <div className="db-grid" />}
      <div className="db-bar">
        <button disabled={busy || from === 0} onClick={() => void go({ offset: 0 })}>First</button>
        <button disabled={busy || from === 0} onClick={() => void go({ offset: Math.max(0, from - 200) })}>Previous</button>
        <button disabled={busy || !rows?.value.more} onClick={() => void go({ offset: from + count })}>Next</button>
        <span className="hint">{busy ? "Reading…" : rows && count > 0 ? `${from + 1}–${from + count}, ${rows.value.took} ms` : ""}</span>
      </div>
    </>
  );
}

function Structure({ params: { connection: id, schema, table }, create }: { params: TableParams; create: boolean }) {
  const [found, setFound] = useState<Table>();
  const [error, setError] = useState("");
  useEffect(() => {
    let gone = false;
    ask(id, dbTable(id, schema, table)).then((t) => !gone && setFound(t), (e) => !gone && setError(said(failure(e))));
    return () => void (gone = true);
  }, []);
  if (error) return <div className="db-error">{error}</div>;
  if (!found) return <div className="db-note">Reading…</div>;
  if (create) return <Source text={found.create} />;
  return (
    <div className="db-scroll db-structure">
      <h4>Columns</h4>
      <table>
        <thead><tr><th>Name</th><th>Type</th><th>Null</th><th>Default</th><th>Extra</th><th>Comment</th></tr></thead>
        <tbody>
          {found.columns.map((c) => (
            <tr key={c.name}>
              <td>{c.key ? <b title="Primary key">{c.name}</b> : c.name}</td>
              <td>{c.type}</td>
              <td>{c.nullable ? "yes" : "no"}</td>
              <td className={c.default === null ? "null" : undefined}>{c.default ?? "none"}</td>
              <td>{c.extra}</td>
              <td>{c.comment}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4>Indexes</h4>
      {!found.indexes.length ? <div className="db-note">None.</div> : (
        <table>
          <thead><tr><th>Name</th><th>Columns</th><th>Unique</th><th>Type</th></tr></thead>
          <tbody>
            {found.indexes.map((i) => <tr key={i.name}><td>{i.name}</td><td>{i.columns.join(", ")}</td><td>{i.unique ? "yes" : "no"}</td><td>{i.kind}</td></tr>)}
          </tbody>
        </table>
      )}
      <h4>Foreign keys</h4>
      {!found.foreign_keys.length ? <div className="db-note">None.</div> : (
        <table>
          <thead><tr><th>Name</th><th>Columns</th><th>References</th><th>On update</th><th>On delete</th></tr></thead>
          <tbody>
            {found.foreign_keys.map((k) => (
              <tr key={k.name}>
                <td>{k.name}</td>
                <td>{k.columns.join(", ")}</td>
                <td>{k.schema === schema ? "" : `${k.schema}.`}{k.table} ({k.references.join(", ")})</td>
                <td>{k.on_update}</td>
                <td>{k.on_delete}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Source({ text }: { text: string }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => createViewer(place.current!, "create.sql", text), [text]);
  return <div ref={place} className="db-part" />;
}
