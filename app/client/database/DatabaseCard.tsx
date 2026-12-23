/** The project's database connections, with their databases and tables. */
import type { IDockviewPanelProps } from "dockview-react";
import { ask as confirm, message } from "../dialog";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { ContextMenu, NameDialog, type MenuAt, type MenuItem, type Question } from "../git/popups";
import { chevron, icons } from "../icons";
import { useProject } from "../project";
import { dbClose, dbObjects, dbRemove, dbSchemas, dbShowSchema, type Connection, type DbObject, type SavedQuery, type Schema } from "./api";
import { changeQuery, deleteQuery, newQuery, openQuery, openTable } from "./cards";
import { forgetNames } from "./completion";
import { Connect } from "./Connect";
import { Form } from "./Form";
import { about, failure, isShown, said } from "./format";
import type { Place } from "./queries";
import { ask, closed, refresh, refreshQueries, useDatabases } from "./store";
import { BackupDialog, krvMenu, KrvTree } from "./krv/KrvTree";
import "./database.css";

export function DatabaseCard({ containerApi }: IDockviewPanelProps) {
  const { root } = useProject();
  const { connections, open, lost, notes, error } = useDatabases(root);
  const [form, setForm] = useState<{ old?: Connection }>();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [menu, setMenu] = useState<MenuAt>();
  const [backup, setBackup] = useState<{ connection: Connection; restore: boolean }>();
  const [question, setQuestion] = useState<Question>();

  if (form) {
    return (
      <div className="database">
        <Form
          root={root}
          old={form.old}
          onDone={(saved) => {
            setForm(undefined);
            if (!saved) return;
            setExpanded((now) => new Set([...now, saved.id]));
            void refresh(root);
          }}
        />
      </div>
    );
  }

  const toggle = (id: string) =>
    setExpanded((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const disconnect = async (c: Connection) => {
    await dbClose(c.id);
    closed(c.id);
  };
  const remove = async (c: Connection) => {
    if (!await confirm(`Remove the connection ${c.name} and its saved passwords? Its queries go to the Trash. The database itself is not touched.`, { title: "Database", kind: "warning", okLabel: "Remove" })) return;
    await dbRemove(root, c.id).catch((e) => message(said(failure(e)), { title: "Database", kind: "error" }));
    closed(c.id);
    await refresh(root);
  };
  const failed = (e: unknown) => void message(said(failure(e)), { title: "Database", kind: "error" });
  const onMenu = (e: MouseEvent, items: MenuItem[]) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, items });
  };

  return (
    <div className="database">
      <div className="db-bar">
        <button onClick={() => setForm({})}>Add Connection…</button>
        {open.size > 0 && <input className="db-find" value={filter} placeholder="Filter tables and queries" onChange={(e) => setFilter(e.target.value)} />}
      </div>
      {error && <div className="db-error">{error}</div>}
      <div className="tree">
        {connections && !connections.length && <div className="db-note">No connections in this project yet.</div>}
        {connections?.map((c) => {
          const isOpen = open.has(c.id);
          return (
            <section key={c.id}>
              <Row
                depth={0}
                open={expanded.has(c.id)}
                onClick={() => toggle(c.id)}
                onMenu={(e) =>
                  onMenu(e, [
                    { label: "New Query", disabled: !isOpen, run: () => void newQuery(containerApi, c.id, c.database).catch(failed) },
                    { label: "Disconnect", disabled: !isOpen, run: () => void disconnect(c) },
                    ...(c.kind === "krv" ? krvMenu(c, isOpen, (restore) => setBackup({ connection: c, restore })) : []),
                    "separator",
                    { label: "Edit…", run: () => setForm({ old: c }) },
                    { label: "Remove…", run: () => void remove(c) },
                  ])}
              >
                <span className={isOpen ? "db-dot open" : "db-dot"} />
                <b>{c.name}</b>
                <span className="hint">{c.krv ? `Deno KRV, ${c.krv.where === "file" ? c.krv.path : c.krv.where === "url" ? "remote" : "default place"}` : `${c.user}@${c.host}${c.ssh ? ` via ${c.ssh.host}` : ""}`}</span>
              </Row>
              {expanded.has(c.id) && notes[c.id] && <div className="db-note db-long">{notes[c.id]}</div>}
              {expanded.has(c.id) && (isOpen
                ? (
                  <Schemas
                    root={root}
                    connection={c}
                    filter={filter}
                    onMenu={onMenu}
                    onTable={(schema, table) => openTable(containerApi, c, schema, table)}
                    onNew={(schema) => void newQuery(containerApi, c.id, schema).catch(failed)}
                    onOpen={(q) => openQuery(containerApi, q)}
                    onRename={(q) =>
                      setQuestion({
                        title: `Rename ${q.name}`,
                        initial: q.name,
                        placeholder: "Name",
                        spaces: true,
                        ok: "Rename",
                        run: (name) => void changeQuery(containerApi, q, q.schema, name.trim()).catch(failed),
                      })}
                    onDelete={async (q) => {
                      const sure = await confirm(`Move the query ${q.name} to the Trash?`, { title: "Database", kind: "warning", okLabel: "Move to Trash" });
                      if (sure) await deleteQuery(containerApi, q).catch(failed);
                    }}
                    onShow={(schema, visible) => void dbShowSchema(root, c.id, schema, visible).then(() => refresh(root)).catch(failed)}
                  />
                )
                : <Connect root={root} connection={c} lost={lost[c.id]} />)}
            </section>
          );
        })}
      </div>
      {backup && <BackupDialog {...backup} onClose={() => setBackup(undefined)} />}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
    </div>
  );
}

type RowProps = { depth: number; open?: boolean; title?: string; onClick: () => void; onMenu?: (e: MouseEvent) => void; children: ReactNode };

function Row({ depth, open, title, onClick, onMenu, children }: RowProps) {
  return (
    <div className="row" title={title} style={{ paddingLeft: 8 + depth * 16 }} onClick={onClick} onContextMenu={onMenu}>
      <span className="db-chevron">{open !== undefined && chevron(open)}</span>
      {children}
    </div>
  );
}

/** Asks once, and again with the button an error comes with. */
function useAsked<T>(id: string, get: () => Promise<T>) {
  const [answer, setAnswer] = useState<{ value?: T; error?: string }>({});
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let gone = false;
    setAnswer({});
    ask(id, get()).then((value) => !gone && setAnswer({ value }), (e) => !gone && setAnswer({ error: said(failure(e)) }));
    return () => void (gone = true);
  }, [turn]);
  return { ...answer, again: () => setTurn((n) => n + 1) };
}

type Menu = (e: MouseEvent, items: MenuItem[]) => void;
type SchemasProps = {
  root: string;
  connection: Connection;
  filter: string;
  onMenu: Menu;
  onTable: (schema: string, table: string) => void;
  onNew: (schema: string) => void;
  onOpen: (q: Place) => void;
  onRename: (q: Place) => void;
  onDelete: (q: Place) => void;
  onShow: (schema: string, visible: boolean) => void;
};

function Schemas({ root, connection, filter, onMenu, onTable, onNew, onShow, ...actions }: SchemasProps) {
  if (connection.kind === "krv") return <KrvObjects {...{ root, connection, filter, onMenu, onTable, onNew, onShow, ...actions }} />;
  const { value, error, again } = useAsked(connection.id, () => dbSchemas(connection.id));
  const { queries } = useDatabases(root);
  const [expanded, setExpanded] = useState<Record<string, boolean>>(connection.database ? { [connection.database]: true } : {});
  const [all, setAll] = useState(false);
  const [unread, setUnread] = useState("");
  useEffect(() => void refreshQueries(connection.id).catch((e) => setUnread(said(failure(e)))), []);
  if (error) return <div className="db-error">{error}</div>;
  if (!value) return <div className="db-note">Reading…</div>;

  const wanted = filter.trim().toLowerCase();
  const saved = (queries[connection.id] ?? []).filter((q) => q.name.toLowerCase().includes(wanted));
  const rowsOf = (list: SavedQuery[], depth: number) =>
    list.map((q) => <QueryRow key={`${q.schema} ${q.name}`} q={{ connection: connection.id, ...q }} depth={depth} onMenu={onMenu} {...actions} />);
  const hidden = value.filter((s) => !isShown(connection, s));
  const row = ({ name }: Schema, shown: boolean) => (
    <div key={name}>
      <Row
        depth={1}
        open={!!expanded[name]}
        onClick={() => setExpanded((now) => ({ ...now, [name]: !now[name] }))}
        onMenu={(e) =>
          onMenu(e, [
            { label: "New Query", run: () => onNew(name) },
            { label: "Refresh Databases", run: () => (forgetNames(connection.id), again()) },
            "separator",
            shown ? { label: "Hide Database", run: () => onShow(name, false) } : { label: "Always Show Database", run: () => onShow(name, true) },
          ])}
      >
        {icons.database}
        <span className={shown ? undefined : "db-dim"}>{name}</span>
      </Row>
      {expanded[name] && (
        <>
          {rowsOf(saved.filter((q) => q.schema === name), 2)}
          <Objects id={connection.id} schema={name} filter={filter} onMenu={onMenu} onTable={onTable} />
        </>
      )}
    </div>
  );
  return (
    <>
      {unread && <div className="db-error">{unread}</div>}
      {/* Those of no database, or of one that is gone. */}
      {rowsOf(saved.filter((q) => !value.some((s) => s.name === q.schema)), 1)}
      {value.filter((s) => isShown(connection, s)).map((s) => row(s, true))}
      {hidden.length > 0 && (
        <Row depth={1} open={all} title={hidden.map((s) => s.name).join(", ")} onClick={() => setAll(!all)}>
          <span className="hint">{hidden.length} hidden {hidden.length === 1 ? "database" : "databases"}</span>
        </Row>
      )}
      {all && hidden.map((s) => row(s, false))}
    </>
  );
}

function KrvObjects({ root, connection, filter, onMenu, onTable, ...actions }: SchemasProps) {
  const { queries } = useDatabases(root);
  const saved = (queries[connection.id] ?? []).filter((q) => q.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <KrvTree
      connection={connection}
      filter={filter}
      row={Row}
      onMenu={onMenu}
      onTable={(table) => onTable("", table)}
      queries={saved.map((q) => <QueryRow key={q.name} q={{ connection: connection.id, ...q }} depth={1} onMenu={onMenu} {...actions} />)}
    />
  );
}

type QueryRowProps = { q: Place; depth: number; onMenu: Menu } & Pick<SchemasProps, "onOpen" | "onRename" | "onDelete">;

function QueryRow({ q, depth, onMenu, onOpen, onRename, onDelete }: QueryRowProps) {
  return (
    <Row
      depth={depth}
      onClick={() => onOpen(q)}
      onMenu={(e) =>
        onMenu(e, [
          { label: "Open", run: () => onOpen(q) },
          { label: "Rename…", run: () => onRename(q) },
          "separator",
          { label: "Move to Trash…", run: () => onDelete(q) },
        ])}
    >
      {icons.editor}
      <span>{q.name}</span>
      <span className="hint">{depth === 1 && q.schema ? `query of ${q.schema}` : "query"}</span>
    </Row>
  );
}

type ObjectsProps = { id: string; schema: string; filter: string; onMenu: Menu; onTable: (schema: string, table: string) => void };

function Objects({ id, schema, filter, onMenu, onTable }: ObjectsProps) {
  const { value, error, again } = useAsked(id, () => dbObjects(id, schema));
  if (error) return <div className="db-error">{error}</div>;
  if (!value) return <div className="db-note">Reading…</div>;
  const wanted = filter.trim().toLowerCase();
  const list = value.filter((o) => o.name.toLowerCase().includes(wanted));
  if (!list.length) return <div className="db-note">{value.length ? "No table has that name." : "No tables."}</div>;
  const detail = (o: DbObject) => (o.view ? "view" : o.rows === null ? "" : about(o.rows));
  return list.map((o) => (
    <Row
      key={o.name}
      depth={2}
      title={o.comment || undefined}
      onClick={() => onTable(schema, o.name)}
      onMenu={(e) =>
        onMenu(e, [
          { label: "Open", run: () => onTable(schema, o.name) },
          { label: "Copy Name", run: () => void navigator.clipboard.writeText(o.name) },
          { label: "Refresh Tables", run: again },
        ])}
    >
      {icons.table}
      <span>{o.name}</span>
      <span className="hint">{detail(o)}</span>
    </Row>
  ));
}
