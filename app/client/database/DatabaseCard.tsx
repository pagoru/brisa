/** The project's databases: the Deno KRV ones, which show beside the list, and the connections to servers. */
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import type { IDockviewPanelProps } from "dockview-react";
import { ask as confirm, message } from "../dialog";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ContextMenu, NameDialog, type MenuAt, type MenuItem, type Question } from "../git/popups";
import { chevron, icons } from "../icons";
import { showSettings, useProject } from "../project";
import { update, useSettings } from "../settings/store";
import { dbClose, dbObjects, dbRemove, dbSchemas, dbShowSchema, type Connection, type DbObject, type SavedQuery, type Schema } from "./api";
import { changeQuery, deleteQuery, newQuery, openQuery, openTable } from "./cards";
import { forgetNames } from "./completion";
import { Connect } from "./Connect";
import { Form } from "./Form";
import { about, failure, isShown, said } from "./format";
import type { Place } from "./queries";
import { ask, closed, refresh, refreshQueries, useDatabases } from "./store";
import { CALLS, IMPORT, krvChoose, krvCopy, krvDatabases, krvDefault, krvFind, krvForget, krvSnapshot, krvTables, changed, type KrvDatabase } from "./krv/api";
import { openFileOf, Remote } from "./krv/Databases";
import type { Wanted } from "./krv/Diagram";
import { KrvPage } from "./krv/KrvPage";
import { fail, useKrv, usePanels } from "./krv/use";
import { KV_CALLS, KV_IMPORT, kvChoose, kvCopy, kvDatabases, kvDefault, kvFind, kvForget, kvSnapshot, kvTree, type KvNode } from "./kv/api";
import type { Wanted as KvWanted } from "./kv/Keys";
import { KvPage } from "./kv/KvPage";
import { Remote as KvRemote } from "./kv/Remote";
import { createQuery } from "./queries";
import "./database.css";

/** Asks for a file, and opens it as plain Deno KV. */
async function openPlain(onChoose: (id: string) => void) {
  const path = await openDialog({ multiple: false, title: "Open a Deno KV database", filters: [{ name: "Deno KV", extensions: ["db", "sqlite", "sqlite3"] }] });
  if (path) await kvChoose({ path: String(path) }).then((c) => onChoose(c.id), fail);
}

/** Less room than this shows the list or a database, not both. */
const NARROW = 720;

export function DatabaseCard({ containerApi, params }: IDockviewPanelProps<{ show?: string; turn?: number }>) {
  const { root } = useProject();
  const { values } = useSettings();
  const krv = values["database.krv.enabled"], kv = values["database.kv.enabled"], mysql = values["database.mysql.enabled"];
  const [files, setFiles] = useState<KrvDatabase[]>([]);
  const [uses, setUses] = useState(false);
  const [usesKv, setUsesKv] = useState(false);
  /** The Deno KV or KRV database that shows. Nothing is the list alone. */
  const [shown, setShown] = useState<string>();
  const [wanted, setWanted] = useState<Wanted>();
  const [kvWanted, setKvWanted] = useState<KvWanted>();
  const [prefix, setPrefix] = useState("");
  const [remote, setRemote] = useState<"krv" | "kv">();
  const [narrow, setNarrow] = useState(false);
  const [panels, setPanels] = usePanels();
  const draft = useRef(0);
  const place = useRef<HTMLDivElement>(null);
  const readFiles = () => Promise.all([krv ? krvDatabases(root).catch(() => []) : [], kv ? kvDatabases(root).catch(() => []) : []]).then((all) => (setFiles(all.flat()), all.flat()));
  const choose = (id: string) => {
    if (id === shown) return;
    if (draft.current) return fail({ kind: "message", message: "Apply or discard the changes of the tables first." });
    setWanted(undefined);
    setKvWanted(undefined);
    setPrefix("");
    void readFiles().then((all) => setShown(id || all.find((f) => f.main)?.id || all[0]?.id));
  };
  useEffect(() => {
    void kvFind(root).then((found) => setUsesKv(!!found), () => {});
    void krvFind(root).then((found) => setUses(!!found), () => {});
    if (!krv && !kv) return setShown(undefined), setFiles([]);
    void readFiles().then((all) => setShown((now) => (all.some((f) => f.id === now) ? now : undefined) ?? (params.show && all.some((f) => f.id === params.show) ? params.show : (all.find((f) => f.main) ?? all[0])?.id)));
    const hear = () => void readFiles();
    addEventListener("brisa:krv", hear);
    return () => removeEventListener("brisa:krv", hear);
  }, [root, krv, kv]);
  useEffect(() => {
    const { show } = params;
    if (show && files.some((f) => f.id === show)) choose(show);
    else if (show) setExpanded((now) => new Set([...now, show]));
  }, [params.turn]);
  useLayoutEffect(() => {
    if (!place.current) return;
    const watch = new ResizeObserver(([e]) => e.contentRect.width && setNarrow(e.contentRect.width < NARROW));
    watch.observe(place.current);
    return () => watch.disconnect();
  }, []);
  const { connections, open, lost, notes, error } = useDatabases(root);
  const [form, setForm] = useState<{ old?: Connection }>();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [menu, setMenu] = useState<MenuAt>();
  const [question, setQuestion] = useState<Question>();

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

  const add = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect(), from = shown ?? "";
    setMenu({ x: r.left, y: r.bottom + 4, items: [
      ...(krv
        ? [
          { label: "New Database…", hint: "Deno KRV", run: () => setQuestion({ title: "New database", initial: files.some((f) => f.name === values["database.krv.file"]) ? "krv/new.db" : values["database.krv.file"], placeholder: "krv/new.db", spaces: true, ok: "Create", run: (create) => void krvChoose(from, { create }).then((c) => choose(c.id), fail) }) },
          { label: "Open Database File…", hint: "Deno KRV", run: () => void openFileOf(from, choose) },
          { label: "Remote Database…", hint: "Deno KRV", run: () => setRemote("krv") },
        ]
        : []),
      ...(kv
        ? [
          { label: "New Database…", hint: "Deno KV", run: () => setQuestion({ title: "New database", initial: files.some((f) => f.name === values["database.kv.file"]) ? "kv/new.db" : values["database.kv.file"], placeholder: "kv/new.db", spaces: true, ok: "Create", run: (create) => void kvChoose({ create }).then((c) => choose(c.id), fail) }) },
          { label: "Open Database File…", hint: "Deno KV", run: () => void openPlain(choose) },
          { label: "Remote Database…", hint: "Deno KV", run: () => setRemote("kv") },
          { label: "Deno's Own for This Project", hint: "Deno.openKv()", run: () => void kvChoose({ own: true }).then((c) => choose(c.id), fail) },
        ]
        : []),
      ...(mysql ? [{ label: "Connection…", hint: "MySQL", run: () => setForm({}) }] : []),
      "separator",
      { label: "Choose Kinds…", hint: "Settings", run: () => showSettings("database") },
    ] });
  };
  const settingsOf = (id: string) => files.find((f) => f.id === id)?.plain ? (choose(id), setKvWanted({ turn: Date.now(), options: true })) : (choose(id), draft.current && id !== shown ? undefined : setWanted({ turn: Date.now(), options: true }));
  const ask = (id: string, to: Omit<KvWanted, "turn">) => (choose(id), setKvWanted({ turn: Date.now(), ...to }));
  const plainMenu = (f: KrvDatabase): MenuItem[] => [
    { label: "New Entry", disabled: f.id === "kv:none", run: () => ask(f.id, { add: true, prefix: f.id === shown ? prefix : "" }) },
    { label: "New Call", disabled: f.id === "kv:none", run: () => void createQuery(KV_CALLS, "", "Call", KV_IMPORT).then((q) => ask(f.id, { call: q.name }), fail) },
    { label: "Back Up Now", disabled: f.remote || f.id === "kv:none", run: () => void kvSnapshot(f.id).then(() => (changed(f.id), message(`${f.name} is backed up.`, { title: "Database" })), fail) },
    { label: "Try on a Copy", disabled: f.copy || f.id === "kv:none", run: () => void kvCopy(f.id).then(choose, fail) },
    "separator",
    { label: "Use in the App", disabled: f.main || f.remote || f.copy, run: () => void kvDefault(f.id).then(() => changed(f.id), fail) },
    ...(f.copy ? [] : [{ label: "Settings", run: () => settingsOf(f.id) }]),
    { label: f.copy ? "Delete Copy" : "Remove from the List", disabled: f.main, run: () => void kvForget(f.id).then(() => (f.id === shown ? choose("") : void readFiles()), fail) },
  ];
  const fileMenu = (f: KrvDatabase): MenuItem[] => f.plain ? plainMenu(f) : [
    { label: "New Call", disabled: f.id === "none", run: () => void createQuery(CALLS, "", "Call", IMPORT).then((q) => (choose(f.id), setWanted({ turn: Date.now(), call: q.name })), fail) },
    { label: "Back Up Now", disabled: f.remote || f.id === "none", run: () => void krvSnapshot(f.id).then(() => (changed(f.id), message(`${f.name} is backed up.`, { title: "Database" })), fail) },
    { label: "Try on a Copy", disabled: f.copy || f.id === "none", run: () => void krvCopy(f.id).then(choose, fail) },
    "separator",
    { label: "Use in the App", disabled: f.main || f.remote || f.copy || f.id === "none", run: () => void krvDefault(f.id).then(() => changed(f.id), fail) },
    ...(f.copy ? [] : [{ label: "Settings", run: () => settingsOf(f.id) }]),
    { label: f.copy ? "Delete Copy" : "Remove from the List", disabled: f.main || f.id === "none", run: () => void krvForget(f.id).then(() => (f.id === shown ? choose("") : void readFiles()), fail) },
  ];
  const queryMenu = {
    onRename: (q: Place) => setQuestion({ title: `Rename ${q.name}`, initial: q.name, placeholder: "Name", spaces: true, ok: "Rename", run: (name) => void changeQuery(containerApi, q, q.schema, name.trim()).catch(failed) }),
    onDelete: async (q: Place) => {
      const sure = await confirm(`Move ${q.name} to the Trash?`, { title: "Database", kind: "warning", okLabel: "Move to Trash" });
      if (sure) await deleteQuery(containerApi, q).catch(failed);
    },
  };
  const plain = !!files.find((f) => f.id === shown)?.plain;
  const beside = (krv || kv) && shown && !form;
  const list = form
    ? (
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
    )
    : (
    <>
      <div className="db-bar">
        <button onClick={add}>Add…</button>
        {(open.size > 0 || files.length > 0) && <input className="db-find" value={filter} placeholder="Filter" onChange={(e) => setFilter(e.target.value)} />}
      </div>
      {error && <div className="db-error">{error}</div>}
      <div className="tree">
        {!krv && uses && (
          <div className="krv-pending">
            <span>This project uses Deno KRV.</span>
            <button className="db-button" onClick={() => update("database.krv.enabled", true)}>Turn On</button>
          </div>
        )}
        {!kv && usesKv && (
          <div className="krv-pending">
            <span>This project uses Deno KV.</span>
            <button className="db-button" onClick={() => update("database.kv.enabled", true)}>Turn On</button>
          </div>
        )}
        {files.map((f) => (
          <section key={f.id}>
            <Row depth={0} open={f.id === shown} on={f.id === shown} onClick={() => choose(f.id)} onMenu={(e) => onMenu(e, fileMenu(f))} onSettings={f.copy ? undefined : () => settingsOf(f.id)}>
              <span className={/none$/.test(f.id) ? "db-dot" : "db-dot open"} />
              <b>{f.name}</b>
              <span className="hint">{f.main ? "used by the app" : f.detail}</span>
            </Row>
            {f.id === shown && f.plain && <KvList root={root} id={f.id} filter={filter} prefix={prefix} onMenu={onMenu} {...queryMenu} onNode={(n) => ask(f.id, n.deeper || n.count > 1 || !n.entry ? { prefix: n.prefix } : { prefix: "", key: n.prefix })} onAdd={(n) => ask(f.id, { add: true, prefix: n.prefix })} onOpen={(q) => ask(f.id, { call: q.name })} />}
            {f.id === shown && !f.plain && <KrvList root={root} id={f.id} filter={filter} onMenu={onMenu} {...queryMenu} onTable={(table) => setWanted({ turn: Date.now(), table })} onOpen={(q) => setWanted({ turn: Date.now(), call: q.name })} />}
          </section>
        ))}
        {connections && (!mysql || !connections.length) && !files.length && <div className="db-note">No databases in this project yet.</div>}
        {mysql && connections?.map((c) => {
          const isOpen = open.has(c.id);
          return (
            <section key={c.id}>
              <Row
                depth={0}
                open={expanded.has(c.id)}
                onClick={() => toggle(c.id)}
                onSettings={() => setForm({ old: c })}
                onMenu={(e) =>
                  onMenu(e, [
                    { label: "New Query", disabled: !isOpen, run: () => void newQuery(containerApi, c.id, c.database).catch(failed) },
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
                    {...queryMenu}
                    onShow={(schema, visible) => void dbShowSchema(root, c.id, schema, visible).then(() => refresh(root)).catch(failed)}
                  />
                )
                : <Connect root={root} connection={c} lost={lost[c.id]} />)}
            </section>
          );
        })}
      </div>
    </>
    );
  return (
    <div className="database dbs" ref={place}>
      {!(beside && (narrow || !panels.left)) && <div className={beside ? "dbs-list" : "dbs-list alone"}>{list}</div>}
      {beside && plain && <KvPage key={shown} id={shown} panels={panels} onPanels={setPanels} wanted={kvWanted} onChoose={choose} onPrefix={setPrefix} onBack={narrow ? () => setShown(undefined) : undefined} />}
      {beside && !plain && <KrvPage key={shown} id={shown} panels={panels} onPanels={setPanels} wanted={wanted} onChoose={choose} onDraft={(n) => (draft.current = n)} onBack={narrow ? () => setShown(undefined) : undefined} />}
      {remote === "krv" && <Remote id={shown ?? ""} onClose={() => setRemote(undefined)} onChoose={(id) => (setRemote(undefined), choose(id))} />}
      {remote === "kv" && <KvRemote onClose={() => setRemote(undefined)} onChoose={(id) => (setRemote(undefined), choose(id))} />}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
    </div>
  );
}

type RowProps = { depth: number; open?: boolean; /** It is the one that shows. */ on?: boolean; title?: string; onClick: () => void; onMenu?: (e: MouseEvent) => void; onSettings?: () => void; children: ReactNode };

function Row({ depth, open, on, title, onClick, onMenu, onSettings, children }: RowProps) {
  return (
    <div className="row" aria-current={on || undefined} title={title} style={{ paddingLeft: 8 + depth * 16 }} onClick={onClick} onContextMenu={onMenu}>
      <span className="db-chevron">{open !== undefined && chevron(open)}</span>
      {children}
      {onSettings && <button className="db-gear" title="Settings of this database" aria-label="Settings of this database" onClick={(e) => (e.stopPropagation(), onSettings())}>{icons.settings}</button>}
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

type KrvListProps = { root: string; id: string; filter: string; onMenu: Menu; onTable: (table: string) => void } & Pick<SchemasProps, "onOpen" | "onRename" | "onDelete">;

/** The calls and the tables of the database that shows. */
function KrvList({ root, id, filter, onMenu, onTable, ...actions }: KrvListProps) {
  const { queries } = useDatabases(root);
  const { value: tables } = useKrv(id, () => krvTables(id));
  useEffect(() => void refreshQueries(CALLS).catch(fail), []);
  const wanted = filter.trim().toLowerCase(), fits = (o: { name: string }) => o.name.toLowerCase().includes(wanted);
  return (
    <>
      {(queries[CALLS] ?? []).filter(fits).map((q) => <QueryRow key={q.name} q={{ connection: CALLS, ...q }} what="call" depth={1} onMenu={onMenu} {...actions} />)}
      {tables?.filter(fits).map((t) => (
        <Row key={t.name} depth={1} onClick={() => onTable(t.name)} onMenu={(e) => onMenu(e, [{ label: "Show Rows", run: () => onTable(t.name) }, { label: "Copy Name", run: () => void navigator.clipboard.writeText(t.name) }])}>
          {icons.table}
          <span>{t.name}</span>
          <span className="hint">{t.count}</span>
        </Row>
      ))}
    </>
  );
}

type KvListProps = { root: string; id: string; filter: string; /** The one that shows. */ prefix: string; onMenu: Menu; onNode: (n: KvNode) => void; onAdd: (n: KvNode) => void } & Pick<SchemasProps, "onOpen" | "onRename" | "onDelete">;

/** The calls and the entries of the Deno KV database that shows, by the parts of their keys. */
function KvList({ root, id, filter, prefix, onMenu, onNode, onAdd, ...actions }: KvListProps) {
  const { queries } = useDatabases(root);
  useEffect(() => void refreshQueries(KV_CALLS).catch(fail), []);
  const wanted = filter.trim().toLowerCase();
  return (
    <>
      {(queries[KV_CALLS] ?? []).filter((q) => q.name.toLowerCase().includes(wanted)).map((q) => <QueryRow key={q.name} q={{ connection: KV_CALLS, ...q }} what="call" depth={1} onMenu={onMenu} {...actions} />)}
      <KvNodes id={id} at="[]" depth={1} filter={wanted} prefix={prefix} onMenu={onMenu} onNode={onNode} onAdd={onAdd} />
    </>
  );
}

function KvNodes({ id, at, depth, filter, prefix, onMenu, onNode, onAdd }: { at: string; depth: number } & Pick<KvListProps, "id" | "filter" | "prefix" | "onMenu" | "onNode" | "onAdd">) {
  const { value } = useKrv(id, () => kvTree(id, at));
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const press = (n: KvNode) => {
    // Pressed again, it closes. A press on another one only shows it.
    if (n.deeper) setOpen((now) => { const next = new Set(now); if (!next.delete(n.prefix) || prefix !== n.prefix) next.add(n.prefix); return next; });
    onNode(n);
  };
  return (
    <>
      {value?.nodes.filter((n) => n.name.toLowerCase().includes(filter)).map((n) => (
        <div key={n.prefix}>
          <Row depth={depth} open={n.deeper ? open.has(n.prefix) : undefined} on={n.prefix === prefix} title={n.prefix} onClick={() => press(n)} onMenu={(e) =>
            onMenu(e, [
              { label: "Show Entries", run: () => onNode(n) },
              { label: "New Entry Here", run: () => onAdd(n) },
              { label: "Copy Prefix", run: () => void navigator.clipboard.writeText(n.prefix) },
            ])}>
            {n.entry && n.count === 1 ? icons.code : icons.folder}
            <span className="kv-node">{n.name}</span>
            {(n.count > 1 || !n.entry) && <span className="hint">{n.count}</span>}
          </Row>
          {n.deeper && open.has(n.prefix) && <KvNodes id={id} at={n.prefix} depth={depth + 1} filter="" prefix={prefix} onMenu={onMenu} onNode={onNode} onAdd={onAdd} />}
        </div>
      ))}
      {!!value?.more && <div className="db-note" style={{ paddingLeft: 26 + depth * 16 }}>{value.more} more</div>}
    </>
  );
}

type QueryRowProps = { q: Place; what?: string; depth: number; onMenu: Menu } & Pick<SchemasProps, "onOpen" | "onRename" | "onDelete">;

function QueryRow({ q, what = "query", depth, onMenu, onOpen, onRename, onDelete }: QueryRowProps) {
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
      <span className="hint">{depth === 1 && q.schema ? `query of ${q.schema}` : what}</span>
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
