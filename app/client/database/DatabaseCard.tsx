/** The project's database connections, with their databases and tables. */
import type { IDockviewPanelProps } from "dockview-react";
import { ask as confirm } from "@tauri-apps/plugin-dialog";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { ContextMenu, type MenuAt, type MenuItem } from "../git/popups";
import { chevron, icons } from "../icons";
import { useProject } from "../project";
import { dbClose, dbObjects, dbRemove, dbSchemas, type Connection, type DbObject } from "./api";
import { openQuery, openTable } from "./cards";
import { Connect } from "./Connect";
import { Form } from "./Form";
import { about, failure, said } from "./format";
import { ask, closed, refresh, useDatabases } from "./store";
import "./database.css";

export function DatabaseCard({ containerApi }: IDockviewPanelProps) {
  const { root } = useProject();
  const { connections, open, lost, notes, error } = useDatabases(root);
  const [form, setForm] = useState<{ old?: Connection }>();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [menu, setMenu] = useState<MenuAt>();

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
    if (!await confirm(`Remove the connection ${c.name} and its saved passwords? The database itself is not touched.`, { title: "Database", kind: "warning", okLabel: "Remove" })) return;
    await dbRemove(root, c.id).catch((e) => confirm(said(failure(e)), { title: "Database", kind: "error" }));
    closed(c.id);
    await refresh(root);
  };
  const onMenu = (e: MouseEvent, items: MenuItem[]) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, items });
  };

  return (
    <div className="database">
      <div className="db-bar">
        <button onClick={() => setForm({})}>Add Connection…</button>
        {open.size > 0 && <input className="db-find" value={filter} placeholder="Filter tables" onChange={(e) => setFilter(e.target.value)} />}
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
                    { label: "New Query", disabled: !isOpen, run: () => openQuery(containerApi, c, c.database) },
                    { label: "Disconnect", disabled: !isOpen, run: () => void disconnect(c) },
                    "separator",
                    { label: "Edit…", run: () => setForm({ old: c }) },
                    { label: "Remove…", run: () => void remove(c) },
                  ])}
              >
                <span className={isOpen ? "db-dot open" : "db-dot"} />
                <b>{c.name}</b>
                <span className="hint">{c.user}@{c.host}{c.ssh && ` via ${c.ssh.host}`}</span>
              </Row>
              {isOpen && expanded.has(c.id) && notes[c.id] && <div className="db-note db-long">{notes[c.id]}</div>}
              {expanded.has(c.id) && (isOpen
                ? <Schemas connection={c} filter={filter} onMenu={onMenu} onTable={(schema, table) => openTable(containerApi, c, schema, table)} onQuery={(schema) => openQuery(containerApi, c, schema)} />
                : <Connect root={root} connection={c} lost={lost[c.id]} />)}
            </section>
          );
        })}
      </div>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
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
type SchemasProps = { connection: Connection; filter: string; onMenu: Menu; onTable: (schema: string, table: string) => void; onQuery: (schema: string) => void };

function Schemas({ connection, filter, onMenu, onTable, onQuery }: SchemasProps) {
  const { value, error, again } = useAsked(connection.id, () => dbSchemas(connection.id));
  const [expanded, setExpanded] = useState<Record<string, boolean>>(connection.database ? { [connection.database]: true } : {});
  if (error) return <div className="db-error">{error}</div>;
  if (!value) return <div className="db-note">Reading…</div>;
  return value.map((schema) => (
    <div key={schema}>
      <Row
        depth={1}
        open={!!expanded[schema]}
        onClick={() => setExpanded((now) => ({ ...now, [schema]: !now[schema] }))}
        onMenu={(e) => onMenu(e, [{ label: "New Query", run: () => onQuery(schema) }, { label: "Refresh Databases", run: again }])}
      >
        {icons.database}
        <span>{schema}</span>
      </Row>
      {expanded[schema] && <Objects id={connection.id} schema={schema} filter={filter} onMenu={onMenu} onTable={onTable} />}
    </div>
  ));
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
