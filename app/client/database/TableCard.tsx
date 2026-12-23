/** A table: its rows by page, its structure and the statement that creates it. */
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createViewer } from "../editor/viewer";
import { useProject } from "../project";
import { dbApply, dbCancel, dbForget, dbHold, dbPage, dbPageText, dbRelease, dbTable, type Page, type Rows, type Table } from "./api";
import { addQuery, type TableParams } from "./cards";
import { partLanguage } from "./completion";
import { Connect } from "./Connect";
import { changes, counted, edited, type Edits } from "./edits";
import { failure, orderBy, said } from "./format";
import { Grid } from "./Grid";
import { SqlField } from "./SqlField";
import { ask, useDatabases } from "./store";
import { KrvTable } from "./krv/KrvTable";
import "./database.css";

const TABS = { rows: "Rows", structure: "Structure", create: "Create Statement" };

export function TableCard({ api, containerApi, params }: IDockviewPanelProps<TableParams>) {
  const { root } = useProject();
  const { connections, open, lost } = useDatabases(root);
  const [tab, setTab] = useState<keyof typeof TABS>("rows");
  const [visible, setVisible] = useState(api.isVisible);
  useEffect(() => {
    const listener = api.onDidVisibilityChange((e) => setVisible(e.isVisible));
    return () => listener.dispose();
  }, [api]);
  const connection = connections?.find((c) => c.id === params.connection);
  if (!connections) return <div className="center">Reading the connections…</div>;
  if (!connection) return <div className="center">The connection of this table was removed.</div>;
  if (!open.has(connection.id)) return <div className="center"><Connect root={root} connection={connection} lost={lost[connection.id]} /></div>;
  if (connection.kind === "krv") return <KrvTable api={api} containerApi={containerApi} connection={connection} params={params} />;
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
      <div className="db-part" hidden={tab !== "rows"}>
        <RowsTab
          name={api.id}
          params={params}
          visible={visible && tab === "rows"}
          toQuery={(text) => addQuery(containerApi, params.connection, params.schema, text)}
        />
      </div>
      {tab !== "rows" && <Structure params={params} create={tab === "create"} />}
    </div>
  );
}

type RowsProps = { name: string; params: TableParams; visible: boolean; toQuery: (text: string) => Promise<void> };

function RowsTab({ name, params: { connection: id, schema, table }, visible, toQuery }: RowsProps) {
  const [page, setPage] = useState<Page>({ schema, table, filter: "", order: "", offset: 0 });
  const [filter, setFilter] = useState("");
  const [order, setOrder] = useState("");
  const [rows, setRows] = useState<{ page: Page; value: Rows }>();
  const [edits, setEdits] = useState<Edits>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"reading" | "saving">();
  const [live, setLive] = useState(false);
  const [typing, setTyping] = useState(false);
  /** The latest read. An answer to another one is late. */
  const turn = useRef(0);
  /** Reads that the server has not answered. */
  const asked = useRef(0);
  /** How long a live read waits: as long as the last one took, so a slow one leaves the server half of the time free. */
  const pause = useRef(1000);
  const fail = (e: unknown) => setError(said(failure(e)));

  /** Reads the page. With `quiet` it is the same again, and nothing shows it. Answers whether it went well. */
  const read = async (quiet = false) => {
    const mine = ++turn.current;
    if (!quiet) {
      setBusy("reading");
      setError("");
    }
    asked.current++;
    const start = performance.now();
    try {
      const value = await ask(id, dbPage(id, name, page));
      if (mine === turn.current) setRows({ page, value });
      return true;
    } catch (e) {
      if (mine === turn.current) fail(e);
      return false;
    } finally {
      asked.current--;
      pause.current = Math.max(1000, performance.now() - start);
      if (mine === turn.current) setBusy(undefined);
    }
  };
  useEffect(() => void read(), [page]);
  useEffect(() => () => {
    turn.current = -1;
    void dbForget(id, name).catch(() => {});
  }, []);

  // Only after the answer to the one before, so a slow server never has two at a time.
  useEffect(() => {
    if (!live || !visible || typing || busy) return;
    let timer = 0;
    let gone = false;
    const next = () => {
      timer = window.setTimeout(async () => {
        // One that was asked before this started may still be under way.
        const good = document.hidden || asked.current > 0 || await read(true);
        if (gone) return;
        if (good) next();
        else setLive(false);
      }, pause.current);
    };
    next();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [live, visible, typing, busy, page]);

  /** What is still being read is no longer wanted, and the new page would wait for it. */
  const go = async (part: Partial<Page>) => {
    if (asked.current) await dbCancel(id, "browse").catch(() => {});
    setPage({ ...page, offset: 0, ...part });
  };
  const apply = () => void go({ filter, order });
  const sort = (column?: string, descending = false) => {
    const next = column === undefined ? "" : orderBy(column, descending);
    setOrder(next);
    void go({ order: next });
  };
  /** A long value is still in its own field, and belongs to a row that this would let go. */
  const unfinished = () => {
    if (typing) setError("First press OK or Cancel in the value below.");
    return typing;
  };
  const drop = () => {
    if (unfinished()) return;
    setEdits({});
    setError("");
    void dbRelease(id, name).catch(() => {});
  };
  const save = async () => {
    if (unfinished()) return;
    // A live read that is under way would show the old values after this.
    turn.current++;
    setBusy("saving");
    setError("");
    try {
      await ask(id, dbApply(id, name, changes(edits)));
      setEdits({});
      await read();
    } catch (e) {
      setBusy(undefined);
      fail(e);
    }
  };
  const query = () => void dbPageText(id, { ...page, filter, order }).then(toQuery).catch(fail);

  const columns = JSON.stringify(rows?.value.columns.map((c) => c.name) ?? []);
  const language = useMemo(() => partLanguage(table, JSON.parse(columns)), [columns]);
  const count = rows?.value.rows.length ?? 0;
  const from = rows?.page.offset ?? 0;
  const dirty = Object.keys(edits).length > 0;
  const bar = (
    <>
        <button disabled={!!busy || from === 0} onClick={() => void go({ offset: 0 })}>First</button>
        <button disabled={!!busy || from === 0} onClick={() => void go({ offset: Math.max(0, from - 200) })}>Previous</button>
        <button disabled={!!busy || !rows?.value.more} onClick={() => void go({ offset: from + count })}>Next</button>
        <label className="db-live" title="Read the rows again every second, or less often if it takes longer">
          <input type="checkbox" checked={live} onChange={(e) => (setLive(e.target.checked), setError(""))} /> Auto refresh
        </label>
        <span className="hint">{busy === "reading" ? "Reading…" : rows && count > 0 ? `${from + 1}–${from + count}, ${rows.value.took} ms` : ""}</span>
        {/* Last, so nothing moves under the mouse. */}
        {busy === "reading" && <button onClick={() => void dbCancel(id, "browse").catch(fail)}>Cancel</button>}
        <span className="db-gap" />
        {dirty
          ? (
            <>
              <span className="hint">{counted(edits)}</span>
              <button disabled={busy === "saving"} onClick={drop}>Discard</button>
              <button className="main" disabled={!!busy} onClick={() => void save()}>{busy === "saving" ? "Saving…" : "Save Changes"}</button>
            </>
          )
          : rows?.value.fixed && <span className="hint db-cut" title={rows.value.fixed}>{rows.value.fixed}</span>}
    </>
  );
  return (
    <>
      <form className="db-bar" onSubmit={(e) => (e.preventDefault(), apply())}>
        <code className="hint">WHERE</code>
        <SqlField label="WHERE" hint="A condition, as id > 100" value={filter} language={language} onChange={setFilter} onEnter={apply} />
        <code className="hint">ORDER BY</code>
        <SqlField label="ORDER BY" hint="As id desc" value={order} language={language} onChange={setOrder} onEnter={apply} />
        <button>{filter === page.filter && order === page.order ? "Reload" : "Apply"}</button>
        <button type="button" title="Add this to the end of the last query, to go on from there" onClick={query}>To Query</button>
      </form>
      {error && <div className="db-error">{error}</div>}
      {rows
        ? (
          <Grid
            id={id}
            name={name}
            rows={rows.value}
            page={rows.page}
            first={from}
            order={page.order}
            onOrder={sort}
            bar={bar}
            editing={{
              edits,
              hold: (row) => ask(id, dbHold(id, name, row)),
              change: (row, column, old, edit) => setEdits((all) => edited(all, row, column, old, edit)),
              typing: setTyping,
            }}
          />
        )
        : (
          <>
            <div className="db-grid" />
            <div className="db-bar">{bar}</div>
          </>
        )}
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
