/** The project's databases: of Deno KRV and of MySQL servers, which show beside the list. */
import type { IDockviewPanelProps } from "dockview-react";
import { ask as confirm, message } from "../dialog";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ContextMenu, NameDialog, type MenuAt, type MenuItem, type Question } from "../git/popups";
import { chevron, icons } from "../icons";
import { showSettings, useProject } from "../project";
import { update, useSettings } from "../settings/store";
import { dbClose, dbConnections, dbObjects, dbRemove, dbSchemas, dbShowSchema, type Connection, type DbObject, type SavedQuery, type Schema } from "./api";
import { changeQuery, deleteQuery, newQuery, openQuery, openTable } from "./cards";
import { forgetNames } from "./completion";
import { Connect } from "./Connect";
import { Form } from "./Form";
import { about, failure, isShown, said } from "./format";
import type { Place } from "./queries";
import { ask, closed, refresh, refreshQueries, useDatabases } from "./store";
import { callsIn, importIn, krvCopy, krvDatabases, krvDefault, krvFind, krvForget, krvSnapshot, krvStamp, krvTables, changed, newIn, type KrvDatabase } from "./krv/api";
import { openFileOf, Remote } from "./krv/Databases";
import type { Wanted } from "./krv/Diagram";
import { KrvPage } from "./krv/KrvPage";
import { Setup } from "./krv/Setup";
import { clear, fail, refresh as refreshKrv, useKrv, usePanels } from "./krv/use";
import * as my from "./mysql/api";
import { MysqlPage } from "./mysql/MysqlPage";
import { Setup as MysqlSetup } from "./mysql/Setup";
import { ENVS, refresh as refreshMysql, useMysql } from "./mysql/use";
import { createQuery } from "./queries";
import "./database.css";

/** A database of the list. */
type Base = ({ kind: "krv" } & KrvDatabase) | ({ kind: "mysql"; remote?: false; none?: false } & my.MyDatabase);

/** Less room than this shows the list or a database, not both. */
const NARROW = 720;

export function DatabaseCard({ containerApi, params }: IDockviewPanelProps<{ show?: string; turn?: number }>) {
  const { root } = useProject();
  const { values } = useSettings();
  const krv = values["database.krv.enabled"], mysql = values["database.mysql.enabled"];
  const [files, setFiles] = useState<Base[]>([]);
  /** Servers that the project names, and that are not in the list. */
  const [found, setFound] = useState<my.MyFound[]>([]);
  /** The project works with MySQL, though it is off. */
  const [usesMysql, setUsesMysql] = useState(false);
  const [uses, setUses] = useState(false);
  /** The database that shows. Nothing is the list alone. */
  const [shown, setShown] = useState<string>();
  const [wanted, setWanted] = useState<Wanted & { query?: string; clear?: boolean }>();
  const [remote, setRemote] = useState(false);
  /** The database whose setup was asked for, or a new one. */
  const [setup, setSetup] = useState<string>();
  /** Opened without its setup, until the card is opened again. */
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  const [narrow, setNarrow] = useState(false);
  const [panels, setPanels] = usePanels();
  const draft = useRef(0);
  const place = useRef<HTMLDivElement>(null);
  const readFiles = async () => {
    const [files, servers] = await Promise.all([krv ? krvDatabases(root).catch(() => []) : [], mysql ? my.myDatabases(root).catch(() => []) : []]);
    const all: Base[] = [...files.map((f) => ({ kind: "krv" as const, ...f })), ...servers.map((d) => ({ kind: "mysql" as const, ...d }))];
    setFiles(all);
    return all;
  };
  const choose = (id: string) => {
    if (id === shown) return setSetup(undefined);
    if (draft.current) return fail({ kind: "message", message: "Apply or discard the changes of the tables first." });
    setWanted(undefined);
    setSetup(undefined);
    void readFiles().then((all) => setShown(id || all.find((f) => f.main)?.id || all[0]?.id));
  };
  useEffect(() => {
    void krvFind(root).then((found) => setUses(!!found), () => {});
    void Promise.all([my.myFind(root), my.myDatabases(root)]).then(([found, all]) => { setFound(found); setUsesMysql(found.length + all.length > 0); }, () => {});
    if (!krv && !mysql) return setShown(undefined), setFiles([]);
    void readFiles().then((all) => setShown((now) => (now && all.some((f) => f.id === now) ? now : undefined) ?? (params.show && all.some((f) => f.id === params.show) ? params.show : (all.find((f) => f.main) ?? all[0])?.id)));
    const hear = () => { void readFiles(); void my.myFind(root).then(setFound, () => {}); };
    addEventListener("brisa:krv", hear);
    addEventListener("brisa:mysql", hear);
    return () => (removeEventListener("brisa:krv", hear), removeEventListener("brisa:mysql", hear));
  }, [root, krv, mysql]);
  const kind = files.find((f) => f.id === shown)?.kind;
  // Tables that change in the editor, or with git, are drawn again.
  useEffect(() => {
    if (!kind || !shown) return;
    const [stamp, tell] = kind === "krv" ? [krvStamp, changed] : [my.myStamp, my.changed];
    let timer: ReturnType<typeof setTimeout> | undefined, last: string | undefined;
    const look = () => void stamp(shown).then((now) => { if (last !== undefined && now !== last) tell(shown); last = now; }, () => {});
    const hear = (e: Event) => {
      if ((e as CustomEvent).detail !== root || (e as { gitOnly?: boolean }).gitOnly) return;
      clearTimeout(timer);
      timer = setTimeout(look, 500);
    };
    look();
    addEventListener("brisa:fs", hear);
    return () => (clearTimeout(timer), removeEventListener("brisa:fs", hear));
  }, [kind, shown, root]);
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
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4, items: [
      ...(krv
        ? [
          { label: "New Database…", hint: "Deno KRV", run: () => (draft.current ? fail({ kind: "message", message: "Apply or discard the changes of the tables first." }) : setSetup(newIn(root))) },
          { label: "Open Database File…", hint: "Deno KRV", run: () => void openFileOf(root, choose) },
          { label: "Remote Database…", hint: "Deno KRV", run: () => setRemote(true) },
        ]
        : []),
      ...(mysql ? [{ label: "Connection…", hint: "MySQL", run: () => setForm({}) }] : []),
      "separator",
      { label: "Choose Kinds…", hint: "Settings", run: () => showSettings("database") },
    ] });
  };
  const settingsOf = (id: string) => (choose(id), draft.current && id !== shown ? undefined : setWanted({ turn: Date.now(), options: true }));
  const serverMenu = (d: my.MyDatabase): MenuItem[] => {
    const folder = my.queriesIn(root), ask = (part: { query?: string; clear?: boolean }) => (choose(d.id), draft.current && d.id !== shown ? undefined : setWanted({ turn: Date.now(), ...part }));
    return [
      { label: "New Query", disabled: d.closed, run: () => void createQuery(folder, "", "Query", "").then((q) => ask({ query: q.name }), fail) },
      { label: "Refresh", disabled: d.closed, run: () => void refreshMysql(d.id, folder) },
      { label: "Back Up Now", disabled: d.closed, run: () => void my.mySnapshot(d.id).then(() => (my.changed(d.id), message(`${d.name} is backed up.`, { title: "Database" })), fail) },
      { label: "Try on a Copy", disabled: d.copy || d.closed, run: () => void my.myCopy(d.id).then(choose, fail) },
      "separator",
      { label: "Use in the App", disabled: d.main || d.copy || d.closed || !d.ready, run: () => void my.myDefault(d.id).then(() => my.changed(d.id), fail) },
      ...(d.copy ? [] : [
        { label: "Settings", disabled: d.closed, run: () => settingsOf(d.id) },
        { label: "Edit Connection…", run: () => void editServer(d.id) },
        { label: "Set Up…", disabled: d.closed, run: () => (choose(d.id), draft.current ? undefined : setSetup(d.id)) },
      ]),
      { label: "Clear Database…", disabled: d.closed, run: () => ask({ clear: true }) },
      { label: d.copy ? "Delete Copy" : "Remove from the List", run: () => void my.myForget(d.id).then(() => (d.id === shown ? choose("") : void readFiles()), fail) },
    ];
  };
  const editServer = (id: string) => dbConnections(root).then((all) => setForm({ old: all.find((c) => id === `my-${c.id}` || id.startsWith(`my-${c.id}:`)) }), fail);
  const fileMenu = (f: KrvDatabase): MenuItem[] => [
    { label: "New Call", disabled: f.none, run: () => void createQuery(callsIn(root), "", "Call", importIn(root)).then((q) => (choose(f.id), setWanted({ turn: Date.now(), call: q.name })), fail) },
    { label: "Refresh", run: () => void refreshKrv(f.id) },
    { label: "Back Up Now", disabled: f.remote || f.none, run: () => void krvSnapshot(f.id).then(() => (changed(f.id), message(`${f.name} is backed up.`, { title: "Database" })), fail) },
    { label: "Try on a Copy", disabled: f.copy || f.none, run: () => void krvCopy(f.id).then(choose, fail) },
    "separator",
    { label: "Use in the App", disabled: f.main || f.remote || f.copy || f.none, run: () => void krvDefault(f.id).then(() => changed(f.id), fail) },
    ...(f.copy ? [] : [{ label: "Settings", run: () => settingsOf(f.id) }, { label: "Set Up…", run: () => (choose(f.id), draft.current ? undefined : setSetup(f.id)) }]),
    { label: "Clear Database…", disabled: f.remote || f.none, run: () => void clear(f.id, f.name, f.copy) },
    { label: f.copy ? "Delete Copy" : "Remove from the List", disabled: f.main || f.none, run: () => void krvForget(f.id).then(() => (f.id === shown ? choose("") : void readFiles()), fail) },
  ];
  const queryMenu = {
    onRename: (q: Place) => setQuestion({ title: `Rename ${q.name}`, initial: q.name, placeholder: "Name", spaces: true, ok: "Rename", run: (name) => void changeQuery(containerApi, q, q.schema, name.trim()).catch(failed) }),
    onDelete: async (q: Place) => {
      const sure = await confirm(`Move ${q.name} to the Trash?`, { title: "Database", kind: "warning", okLabel: "Move to Trash" });
      if (sure) await deleteQuery(containerApi, q).catch(failed);
    },
  };
  const file = files.find((f) => f.id === shown);
  /** What to set up: what was asked for, or a database that never was. */
  const toSet = form ? undefined : setup ?? (file && !file.ready && !(file.kind === "mysql" && file.closed) && !later.has(file.id) ? file.id : undefined);
  const beside = (krv || mysql) && (shown || toSet) && !form;
  const onServer = files.some((f) => f.kind === "mysql" && f.id === (toSet ?? shown));
  const cancel = (id: string) => { setSetup(undefined); setLater((now) => new Set([...now, id])); };
  const wants = filter.trim().toLowerCase(), named = (name: string) => name.toLowerCase().includes(wants);
  const list = form
    ? (
      <Form
        root={root}
        old={form.old}
        onDone={(saved) => {
          setForm(undefined);
          if (!saved) return;
          void refresh(root);
          void readFiles().then((all) => { const id = `my-${saved.id}`; if (all.some((f) => f.id === id)) my.changed(id), setShown(id); });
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
        {!mysql && usesMysql && (
          <div className="krv-pending">
            <span>This project uses MySQL.</span>
            <button className="db-button" onClick={() => update("database.mysql.enabled", true)}>Turn On</button>
          </div>
        )}
        {files.filter((f) => named(f.name) || f.id === shown).map((f) => (
          <section key={f.id} className={named(f.name) ? undefined : "other"}>
            <Row depth={0} open={f.id === shown} on={f.id === shown} onClick={() => choose(f.id)} onMenu={(e) => onMenu(e, f.kind === "krv" ? fileMenu(f) : serverMenu(f))} onSettings={f.copy ? undefined : () => settingsOf(f.id)}>
              <span className={f.none || (f.kind === "mysql" && f.closed) ? "db-dot" : "db-dot open"} />
              <b>{f.name}</b>
              <span className="hint">{f.main && f.kind === "krv" ? "used by the app" : f.detail}</span>
              {f.kind === "mysql" && f.env !== "local" && !f.copy && <span className={`my-env ${f.env}`}>{ENVS[f.env].name}</span>}
            </Row>
            {f.id === shown && f.kind === "krv" && <KrvList root={root} id={f.id} filter={named(f.name) ? "" : filter} onMenu={onMenu} {...queryMenu} onTable={(table) => setWanted({ turn: Date.now(), table })} onOpen={(q) => setWanted({ turn: Date.now(), call: q.name })} />}
            {f.id === shown && f.kind === "mysql" && !f.closed && <MysqlList root={root} id={f.id} filter={named(f.name) ? "" : filter} onMenu={onMenu} {...queryMenu} onTable={(table) => setWanted({ turn: Date.now(), table })} onOpen={(q) => setWanted({ turn: Date.now(), query: q.name })} />}
          </section>
        ))}
        {mysql && found.map((f) => (
          <div key={f.id} className="krv-pending my-offer">
            <span><b>{f.name}</b> <span className="hint">{f.detail}</span></span>
            <button className="db-button" onClick={() => void my.myChoose(f.id).then((c) => (setFound([]), choose(c.id)), fail)}>{f.act}</button>
          </div>
        ))}
        {connections && (!mysql || !connections.length) && !files.length && !found.length && <div className="db-note">No databases in this project yet.</div>}
        {mysql && connections?.filter((c) => !files.some((f) => f.id === `my-${c.id}` || f.id.startsWith(`my-${c.id}:`))).filter((c) => named(c.name) || open.has(c.id)).map((c) => {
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
      {beside && toSet && onServer && <MysqlSetup key={toSet} id={toSet} root={root} onDone={(id) => { my.changed(id); setSetup(undefined); void readFiles().then(() => setShown(id)); }} onCancel={() => cancel(toSet)} />}
      {beside && toSet && !onServer && (
        <Setup
          key={toSet}
          id={toSet}
          root={root}
          onChoose={choose}
          onDone={(id) => { changed(id); setSetup(undefined); void readFiles().then(() => setShown(id)); }}
          onCancel={() => cancel(toSet)}
        />
      )}
      {beside && !toSet && shown && onServer && <MysqlPage onSetup={() => setSetup(shown)} key={shown} id={shown} panels={panels} onPanels={setPanels} wanted={wanted} onChoose={choose} onEdit={() => void editServer(shown)} onDraft={(n) => (draft.current = n)} onBack={narrow ? () => setShown(undefined) : undefined} />}
      {beside && !toSet && shown && !onServer && <KrvPage onSetup={() => setSetup(shown)} key={shown} id={shown} panels={panels} onPanels={setPanels} wanted={wanted} onChoose={choose} onDraft={(n) => (draft.current = n)} onBack={narrow ? () => setShown(undefined) : undefined} />}
      {remote && <Remote root={root} onClose={() => setRemote(false)} onChoose={(id) => (setRemote(false), choose(id))} />}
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
  const folder = callsIn(root);
  useEffect(() => void refreshQueries(folder).catch(fail), [folder]);
  const wanted = filter.trim().toLowerCase(), fits = (o: { name: string }) => o.name.toLowerCase().includes(wanted);
  return (
    <>
      {(queries[folder] ?? []).filter(fits).map((q) => <QueryRow key={q.name} q={{ connection: folder, ...q }} what="call" depth={1} onMenu={onMenu} {...actions} />)}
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

/** The queries, the tables and the views of the database that shows. */
function MysqlList({ root, id, filter, onMenu, onTable, ...actions }: KrvListProps) {
  const { queries } = useDatabases(root);
  const { value: tables } = useMysql(id, () => my.myTables(id));
  const folder = my.queriesIn(root);
  useEffect(() => void refreshQueries(folder).catch(fail), [folder]);
  const wanted = filter.trim().toLowerCase(), fits = (o: { name: string }) => o.name.toLowerCase().includes(wanted);
  return (
    <>
      {(queries[folder] ?? []).filter(fits).map((q) => <QueryRow key={q.name} q={{ connection: folder, ...q }} depth={1} onMenu={onMenu} {...actions} />)}
      {tables?.filter(fits).map((t) => (
        <Row key={t.name} depth={1} onClick={() => onTable(t.name)} onMenu={(e) => onMenu(e, [{ label: "Show Rows", run: () => onTable(t.name) }, { label: "Copy Name", run: () => void navigator.clipboard.writeText(t.name) }])}>
          {icons.table}
          <span>{t.name}</span>
          <span className="hint">{t.view ? "view" : t.count}</span>
        </Row>
      ))}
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
