/** The project's databases, which show beside the list: the files of Deno KRV, Deno KV and SQLite, and those of MySQL servers. */
import type { IDockviewPanelProps } from "dockview-react";
import { ask as confirm, message } from "@brisa/parts/dialog";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ContextMenu, NameDialog, type MenuAt, type MenuItem, type Question } from "@brisa/parts/git/popups";
import { chevron, icons } from "@brisa/parts/icons";
import { showSettings, useProject } from "@brisa/parts/project";
import { update, useSettings } from "@brisa/parts/settings/store";
import { dbClose, dbConnections, dbObjects, dbRemove, dbSchemas, dbShowSchema, type Connection, type DbObject, type SavedQuery, type Schema } from "@brisa/parts/database/api";
import { changeQuery, deleteQuery, newQuery, openQuery, openTable } from "./cards";
import { forgetNames } from "./completion";
import { Connect } from "./Connect";
import { Form } from "./Form";
import { about, failure, isShown, said } from "@brisa/parts/database/format";
import type { Place } from "./queries";
import { ask, closed, refresh, refreshQueries, useDatabases } from "./store";
import { callsIn, importIn, krvCopy, krvDatabases, krvDefault, krvFind, krvForget, krvSnapshot, krvStamp, krvTables, changed, newIn, type KrvDatabase } from "./krv/api";
import * as lite from "./sqlite/api";
import { openFileOf as openLite } from "./sqlite/Databases";
import { Setup as SetupLite } from "./sqlite/Setup";
import { SqlitePage } from "./sqlite/SqlitePage";
import { clear as clearLite, refresh as refreshLite } from "./sqlite/use";
import { openFileOf, Remote } from "./krv/Databases";
import type { Wanted } from "./krv/Diagram";
import { KrvPage } from "./krv/KrvPage";
import { Setup } from "./krv/Setup";
import { clear, fail, refresh as refreshKrv, usePanels, useRead } from "./krv/use";
import { callsIn as kvCallsIn, isKv, kvChoose, kvCopy, kvDatabases, kvDefault, kvFind, kvForget, kvInfo, kvSnapshot, newIn as newKvIn } from "./kv/api";
import type { Wanted as KvWanted } from "./kv/Keys";
import { KvPage } from "./kv/KvPage";
import { KvList } from "./kv/List";
import { openFileOf as openKvFileOf, Remote as KvRemote } from "./kv/Remote";
import { Setup as KvSetup } from "./kv/Setup";
import { clear as clearKv, refresh as refreshKv } from "./kv/use";
import * as my from "./mysql/api";
import { Gate } from "./mysql/Gate";
import { MysqlPage } from "./mysql/MysqlPage";
import { Setup as MysqlSetup } from "./mysql/Setup";
import { ENVS, refresh as refreshMysql, useMysql } from "./mysql/use";
import { createQuery } from "./queries";
import "@brisa/parts/database/database.css";

/** A database that is a file, or a remote one that works as if it was. */
type FileDb = Omit<KrvDatabase, "remote"> & { kind: "krv" | "kv" | "sqlite"; remote?: boolean };
/** One of a server. */
type ServerDb = { kind: "mysql"; none?: false; remote?: false } & my.MyDatabase;
/** What the kinds with tables do in the list. */
const acts = {
  krv: { queries: callsIn, start: importIn, word: "Call", newIn, stamp: krvStamp, refresh: refreshKrv, clear, copy: krvCopy, snapshot: krvSnapshot, use: krvDefault, forget: krvForget, changed },
  sqlite: { queries: lite.queriesIn, start: () => "", word: "Query", newIn: lite.newIn, stamp: lite.liteStamp, refresh: refreshLite, clear: clearLite, copy: lite.liteCopy, snapshot: lite.liteSnapshot, use: lite.liteDefault, forget: lite.liteForget, changed: lite.changed },
};
const kindOf = (id: string): (FileDb | ServerDb)["kind"] => (id.startsWith("my-") ? "mysql" : id.startsWith("sqlite\0") ? "sqlite" : isKv(id) ? "kv" : "krv");
const NAMES = { krv: "Deno KRV", kv: "Deno KV", sqlite: "SQLite", mysql: "MySQL" };
const EVENTS = ["brisa:krv", "brisa:sqlite", "brisa:mysql"];

/** Less room than this shows the list or a database, not both. */
const NARROW = 720;

export function DatabaseCard({ containerApi, params }: IDockviewPanelProps<{ show?: string; turn?: number }>) {
  const { root } = useProject();
  const { values } = useSettings();
  const krv = values["database.krv.enabled"], kv = values["database.kv.enabled"], sqlite = values["database.sqlite.enabled"], mysql = values["database.mysql.enabled"];
  const [files, setFiles] = useState<(FileDb | ServerDb)[]>([]);
  /** The kinds that the project has something of. */
  const [uses, setUses] = useState({ krv: false, kv: false, sqlite: false, mysql: false });
  /** Servers that the project names, and that are not in the list. */
  const [found, setFound] = useState<my.MyFound[]>([]);
  /** The one of them that connects. */
  const [adding, setAdding] = useState("");
  /** The database that shows. Nothing is the list alone. */
  const [shown, setShown] = useState<string>();
  const [wanted, setWanted] = useState<Wanted & { query?: string; clear?: boolean }>();
  const [kvWanted, setKvWanted] = useState<KvWanted>();
  /** Which entries of a Deno KV one show. */
  const [prefix, setPrefix] = useState("");
  const [remote, setRemote] = useState<"krv" | "kv">();
  /** The database whose setup was asked for, or a new one. */
  const [setup, setSetup] = useState<string>();
  /** Opened without its setup, until the card is opened again. */
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  const [narrow, setNarrow] = useState(false);
  const [panels, setPanels] = usePanels();
  const draft = useRef(0);
  const place = useRef<HTMLDivElement>(null);
  const readFiles = async () => {
    const none = () => [];
    const [tables, plain, sql, servers] = await Promise.all([krv ? krvDatabases(root).catch(none) : [], kv ? kvDatabases(root).catch(none) : [], sqlite ? lite.liteDatabases(root).catch(none) : [], mysql ? my.myDatabases(root).catch(none) : []]);
    // A file of Deno KV without tables is of one kind only.
    const path = (f: KrvDatabase) => f.id.split("\0").at(-1), own = new Set(plain.filter((f) => !f.tables && !f.none).map(path));
    const all: (FileDb | ServerDb)[] = [
      ...tables.filter((f) => f.main || f.copy || !own.has(path(f))).map((f) => ({ ...f, kind: "krv" as const })),
      ...plain.map((f) => ({ ...f, kind: "kv" as const })),
      ...sql.map((f) => ({ ...f, kind: "sqlite" as const })),
      ...servers.map((f) => ({ ...f, kind: "mysql" as const })),
    ];
    setFiles(all);
    return all;
  };
  const choose = (id: string) => {
    if (id === shown) return setSetup(undefined);
    if (draft.current) return fail({ kind: "message", message: "Apply or discard the changes of the tables first." });
    setWanted(undefined);
    setKvWanted(undefined);
    setPrefix("");
    setSetup(undefined);
    void readFiles().then((all) => setShown(id || all.find((f) => f.main)?.id || all[0]?.id));
  };
  useEffect(() => {
    void Promise.all([krvFind(root), kvFind(root), lite.liteFind(root), my.myUsed(root)].map((p: Promise<unknown>) => p.catch(() => null))).then(([a, b, c, d]) => setUses({ krv: !!a, kv: !!b, sqlite: !!c, mysql: !!d }));
    void readFiles().then((all) => setShown((now) => (all.some((f) => f.id === now) ? now : undefined) ?? (params.show && all.some((f) => f.id === params.show) ? params.show : (all.find((f) => f.main) ?? all[0])?.id)));
    const hear = () => { void readFiles(); void my.myFind(root).then(setFound, () => {}); };
    void my.myFind(root).then(setFound, () => {});
    for (const event of EVENTS) addEventListener(event, hear);
    return () => EVENTS.forEach((event) => removeEventListener(event, hear));
  }, [root, krv, kv, sqlite, mysql]);
  // Tables that change in the editor, or with git, are drawn again.
  useEffect(() => {
    const kind = shown && kindOf(shown);
    if (!kind || kind === "kv") return;
    const { stamp, changed } = kind === "mysql" ? { stamp: my.myStamp, changed: my.changed } : acts[kind];
    let timer: ReturnType<typeof setTimeout> | undefined, last: string | undefined;
    const look = () => void stamp(shown).then((now) => { if (last !== undefined && now !== last) changed(shown); last = now; }, () => {});
    const hear = (e: Event) => {
      if ((e as CustomEvent).detail !== root || (e as { gitOnly?: boolean }).gitOnly) return;
      clearTimeout(timer);
      timer = setTimeout(look, 500);
    };
    look();
    addEventListener("brisa:fs", hear);
    return () => (clearTimeout(timer), removeEventListener("brisa:fs", hear));
  }, [shown, root]);
  useEffect(() => {
    const { show } = params;
    // A file that was opened in the editor: it joins the list, after the list was read.
    if (show?.startsWith("file:")) void readFiles().then(() => lite.liteChoose(root, show.slice(5))).then(choose, fail);
    else if (show && files.some((f) => f.id === show)) choose(show);
    else if (show) setExpanded((now) => new Set([...now, show]));
  }, [params.turn]);
  useLayoutEffect(() => {
    if (!place.current) return;
    const watch = new ResizeObserver(([e]) => e.contentRect.width && setNarrow(e.contentRect.width < NARROW));
    watch.observe(place.current);
    return () => watch.disconnect();
  }, []);
  const { connections, open, lost, notes, error } = useDatabases(root);
  // One that connects may be of a database in the list.
  useEffect(() => { if (mysql) void readFiles(); }, [open]);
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

  const create = (id: string) => (draft.current ? fail({ kind: "message", message: "Apply or discard the changes of the tables first." }) : setSetup(id));
  const add = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4, items: [
      ...(krv
        ? [
          { label: "New Database…", hint: "Deno KRV", run: () => create(newIn(root)) },
          { label: "Open Database File…", hint: "Deno KRV", run: () => void openFileOf(root, choose) },
          { label: "Remote Database…", hint: "Deno KRV", run: () => setRemote("krv") },
        ]
        : []),
      ...(kv
        ? [
          { label: "New Database…", hint: "Deno KV", run: () => create(newKvIn(root)) },
          { label: "Open Database File…", hint: "Deno KV", run: () => void openKvFileOf(root, choose) },
          { label: "Remote Database…", hint: "Deno KV", run: () => setRemote("kv") },
          { label: "Deno's Own for This Project", hint: "Deno.openKv()", run: () => void kvChoose(root, { own: true }).then(choose, fail) },
        ]
        : []),
      ...(sqlite
        ? [
          { label: "New Database…", hint: "SQLite", run: () => create(lite.newIn(root)) },
          { label: "Open Database File…", hint: "SQLite", run: () => void openLite(root, choose) },
        ]
        : []),
      ...(mysql ? [{ label: "Connection…", hint: "MySQL", run: () => setForm({}) }] : []),
      "separator",
      { label: "Choose Kinds…", hint: "Settings", run: () => showSettings("database") },
    ] });
  };
  const settingsOf = (id: string) => (choose(id), draft.current && id !== shown ? undefined : isKv(id) ? setKvWanted({ turn: Date.now(), options: true }) : setWanted({ turn: Date.now(), options: true }));
  const serverMenu = (d: my.MyDatabase): MenuItem[] => {
    const folder = my.queriesIn(root), ask = (part: { query?: string; clear?: boolean }) => (choose(d.id), draft.current && d.id !== shown ? undefined : setWanted({ turn: Date.now(), ...part }));
    return [
      { label: "New Query", disabled: d.closed, run: () => void createQuery(folder, "", "Query", "").then((q) => ask({ query: q.name }), fail) },
      { label: "Refresh", disabled: d.closed, run: () => void refreshMysql(d.id, folder) },
      { label: d.closed ? "Connect" : "Disconnect", disabled: d.copy, run: () => (d.closed ? choose(d.id) : draft.current && d.id === shown ? fail({ kind: "message", message: "Apply or discard the changes of the tables first." }) : void dbClose(d.connection).then(() => (closed(d.connection), d.id === shown && setShown(undefined)))) },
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
      { label: d.copy ? "Delete Copy" : "Remove from the List…", run: () => void forget(d) },
    ];
  };
  const forget = async (d: my.MyDatabase) => {
    const last = !files.some((f) => f.kind === "mysql" && f.connection === d.connection && f.id !== d.id);
    if (!d.copy && !await confirm(`Take ${d.name} off the list?${last ? " Its connection goes too, with its saved passwords. Its own queries go to the Trash." : ""} Nothing on the server changes.`, { title: "Database", kind: "warning", okLabel: "Remove" })) return;
    await my.myForget(d.id).then(() => { if (last) closed(d.connection); void refresh(root); if (d.id === shown) draft.current = 0, choose(""); else void readFiles(); }, fail);
  };
  const editServer = (id: string) => dbConnections(root).then((all) => setForm({ old: all.find((c) => c.id === my.connectionOf(id)) }), fail);
  /** Shows something of a Deno KV database. */
  const go = (id: string, to: Omit<KvWanted, "turn">) => (choose(id), draft.current && id !== shown ? undefined : setKvWanted({ turn: Date.now(), ...to }));
  const kvMenu = (f: FileDb): MenuItem[] => [
    { label: "New Entry", disabled: f.none, run: () => go(f.id, { add: true, prefix: f.id === shown ? prefix : "" }) },
    { label: "New Call", disabled: f.none, run: () => void kvInfo(f.id).then(({ start }) => createQuery(kvCallsIn(root), "", "Call", start)).then((q) => go(f.id, { call: q.name }), fail) },
    { label: "Refresh", run: () => void refreshKv(f.id) },
    { label: "Back Up Now", disabled: f.remote || f.none, run: () => void kvSnapshot(f.id).then(() => (changed(f.id), message(`${f.name} is backed up.`, { title: "Database" })), fail) },
    { label: "Try on a Copy", disabled: f.copy || f.none, run: () => void kvCopy(f.id).then(choose, fail) },
    "separator",
    { label: "Use in the App", disabled: f.main || f.remote || f.copy || f.none, run: () => void kvDefault(f.id).then(() => changed(f.id), fail) },
    ...(f.copy ? [] : [{ label: "Settings", run: () => settingsOf(f.id) }, { label: "Set Up…", run: () => (choose(f.id), draft.current ? undefined : setSetup(f.id)) }]),
    { label: "Clear Database…", disabled: f.remote || f.none, run: () => void clearKv(f.id, f.name, f.copy) },
    { label: f.copy ? "Delete Copy" : "Remove from the List", disabled: f.main || f.none, run: () => void kvForget(f.id).then(() => (f.id === shown ? choose("") : void readFiles()), fail) },
  ];
  const fileMenu = (f: FileDb): MenuItem[] => {
    if (f.kind === "kv") return kvMenu(f);
    const { queries, start, word, ...act } = acts[f.kind];
    return [
      { label: `New ${word}`, disabled: f.none, run: () => void createQuery(queries(root), "", word, start(root)).then((q) => (choose(f.id), setWanted({ turn: Date.now(), call: q.name })), fail) },
      { label: "Refresh", run: () => void act.refresh(f.id) },
      { label: "Back Up Now", disabled: f.remote || f.none, run: () => void act.snapshot(f.id).then(() => (act.changed(f.id), message(`${f.name} is backed up.`, { title: "Database" })), fail) },
      { label: "Try on a Copy", disabled: f.copy || f.none, run: () => void act.copy(f.id).then(choose, fail) },
      "separator",
      { label: "Use in the App", disabled: f.main || f.remote || f.copy || f.none, run: () => void act.use(f.id).then(() => act.changed(f.id), fail) },
      ...(f.copy ? [] : [{ label: "Settings", run: () => settingsOf(f.id) }, { label: "Set Up…", run: () => (choose(f.id), draft.current ? undefined : setSetup(f.id)) }]),
      { label: "Clear Database…", disabled: f.remote || f.none, run: () => void act.clear(f.id, f.name, f.copy) },
      { label: f.copy ? "Delete Copy" : "Remove from the List", disabled: f.main || f.none, run: () => void act.forget(f.id).then(() => (f.id === shown ? choose("") : void readFiles()), fail) },
    ];
  };
  const queryMenu = {
    onRename: (q: Place) => setQuestion({ title: `Rename ${q.name}`, initial: q.name, placeholder: "Name", spaces: true, ok: "Rename", run: (name) => void changeQuery(containerApi, q, q.schema, name.trim()).catch(failed) }),
    onDelete: async (q: Place) => {
      const sure = await confirm(`Move ${q.name} to the Trash?`, { title: "Database", kind: "warning", okLabel: "Move to Trash" });
      if (sure) await deleteQuery(containerApi, q).catch(failed);
    },
  };
  const file = files.find((f) => f.id === shown);
  /** What to set up: what was asked for, or a database that never was. */
  const toSet = form ? undefined : setup ?? (file && !file.ready && !later.has(file.id) ? file.id : undefined);
  const beside = (shown || toSet) && !form;
  const server = files.find((f): f is ServerDb => f.kind === "mysql" && f.id === (toSet ?? shown));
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
        {(["krv", "kv", "sqlite", "mysql"] as const).filter((kind) => uses[kind] && !values[`database.${kind}.enabled`]).map((kind) => (
          <div key={kind} className="krv-pending">
            <span>This project uses {NAMES[kind]}.</span>
            <button className="db-button" onClick={() => update(`database.${kind}.enabled`, true)}>Turn On</button>
          </div>
        ))}
        {files.filter((f) => named(f.name) || f.id === shown).map((f) => (
          <section key={f.id} className={named(f.name) ? undefined : "other"}>
            <Row depth={0} open={f.id === shown} on={f.id === shown} onClick={() => choose(f.id)} onMenu={(e) => onMenu(e, f.kind === "mysql" ? serverMenu(f) : fileMenu(f))} onSettings={f.copy ? undefined : () => settingsOf(f.id)}>
              <span className={f.none || (f.kind === "mysql" && f.closed) ? "db-dot" : "db-dot open"} />
              <b>{f.name}</b>
              <span className="hint">{f.main && f.kind !== "mysql" ? "used by the app" : f.detail}</span>
              {f.kind === "mysql" && f.env !== "local" && !f.copy && <span className={`my-env ${f.env}`}>{ENVS[f.env].name}</span>}
            </Row>
            {f.id === shown && f.kind === "kv" && (
              <KvList root={root} id={f.id} filter={named(f.name) ? "" : filter} prefix={prefix} onMenu={onMenu} {...queryMenu} onNode={(n) => go(f.id, n.deeper || n.count > 1 || !n.entry ? { prefix: n.prefix } : { prefix: "", key: n.prefix })} onAdd={(n) => go(f.id, { add: true, prefix: n.prefix })} onOpen={(q) => go(f.id, { call: q.name })} />
            )}
            {f.id === shown && f.kind !== "kv" && f.kind !== "mysql" && <FileList root={root} id={f.id} kind={f.kind} filter={named(f.name) ? "" : filter} onMenu={onMenu} {...queryMenu} onTable={(table) => setWanted({ turn: Date.now(), table })} onOpen={(q) => setWanted({ turn: Date.now(), call: q.name })} />}
            {f.id === shown && f.kind === "mysql" && !f.closed && <MysqlList root={root} id={f.id} filter={named(f.name) ? "" : filter} onMenu={onMenu} {...queryMenu} onTable={(table) => setWanted({ turn: Date.now(), table })} onOpen={(q) => setWanted({ turn: Date.now(), query: q.name })} onCard={(table) => { const c = connections?.find((c) => c.id === f.connection); if (c) openTable(containerApi, c, f.database, table); }} onOwn={(q) => openQuery(containerApi, q)} connection={f.connection} />}
          </section>
        ))}
        {mysql && found.map((f) => (
          <div key={f.id} className="krv-pending my-offer">
            <span><b>{f.name}</b> <span className="hint">{f.detail}</span></span>
            <button className="db-button" disabled={!!adding} onClick={() => { setAdding(f.id); void my.myChoose(root, f.id).then(async (id) => { await refresh(root); setFound([]); choose(id); }, fail).finally(() => setAdding("")); }}>{adding === f.id ? "Connecting…" : f.act}</button>
          </div>
        ))}
        {connections && (!mysql || !connections.length) && !files.length && !found.length && <div className="db-note">No databases in this project yet.</div>}
        {mysql && connections?.filter((c) => !files.some((f) => f.kind === "mysql" && f.connection === c.id)).filter((c) => named(c.name) || open.has(c.id)).map((c) => {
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
  const SetupPage = toSet && kindOf(toSet) !== "krv" ? (isKv(toSet) ? KvSetup : SetupLite) : Setup, Page = shown && kindOf(shown) === "sqlite" ? SqlitePage : KrvPage;
  return (
    <div className="database dbs" ref={place}>
      {!(beside && (narrow || !panels.left)) && <div className={beside ? "dbs-list" : "dbs-list alone"}>{list}</div>}
      {beside && toSet && server && <Gate key={toSet} database={server} onBack={narrow ? () => cancel(toSet) : undefined}><MysqlSetup id={toSet} database={server.database} root={root} onDone={(id) => { my.changed(id); setSetup(undefined); void readFiles().then(() => setShown(id)); }} onCancel={() => cancel(toSet)} /></Gate>}
      {beside && toSet && !server && (
        <SetupPage
          key={toSet}
          id={toSet}
          root={root}
          onChoose={choose}
          onDone={(id) => { (kindOf(id) === "sqlite" ? lite.changed : changed)(id); setSetup(undefined); void readFiles().then(() => setShown(id)); }}
          onCancel={() => cancel(toSet)}
        />
      )}
      {beside && !toSet && shown && server && <Gate key={shown} database={server} onBack={narrow ? () => setShown(undefined) : undefined}><MysqlPage onSetup={() => setSetup(shown)} onForget={() => void forget(server)} id={shown} panels={panels} onPanels={setPanels} wanted={wanted} onChoose={choose} onEdit={() => void editServer(shown)} onDraft={(n) => (draft.current = n)} onBack={narrow ? () => setShown(undefined) : undefined} /></Gate>}
      {beside && !toSet && shown && isKv(shown) && <KvPage key={shown} id={shown} panels={panels} onPanels={setPanels} wanted={kvWanted} onChoose={choose} onPrefix={setPrefix} onSetup={(fresh) => setSetup(fresh ? newKvIn(root) : shown)} onBack={narrow ? () => setShown(undefined) : undefined} />}
      {beside && !toSet && shown && !server && !isKv(shown) && <Page onSetup={() => setSetup(shown)} key={shown} id={shown} panels={panels} onPanels={setPanels} wanted={wanted} onChoose={choose} onDraft={(n) => (draft.current = n)} onBack={narrow ? () => setShown(undefined) : undefined} />}
      {remote === "krv" && <Remote root={root} onClose={() => setRemote(undefined)} onChoose={(id) => (setRemote(undefined), choose(id))} />}
      {remote === "kv" && <KvRemote root={root} onClose={() => setRemote(undefined)} onChoose={(id) => (setRemote(undefined), choose(id))} />}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
    </div>
  );
}

export type RowProps = { depth: number; open?: boolean; /** It is the one that shows. */ on?: boolean; title?: string; onClick: () => void; onMenu?: (e: MouseEvent) => void; onSettings?: () => void; children: ReactNode };

export function Row({ depth, open, on, title, onClick, onMenu, onSettings, children }: RowProps) {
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

export type Menu = (e: MouseEvent, items: MenuItem[]) => void;
export type SchemasProps = {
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

type FileListProps = { root: string; id: string; kind: keyof typeof acts; filter: string; onMenu: Menu; onTable: (table: string) => void } & Pick<SchemasProps, "onOpen" | "onRename" | "onDelete">;

/** The calls or queries, and the tables of the database that shows. */
function FileList({ root, id, kind, filter, onMenu, onTable, ...actions }: FileListProps) {
  const { queries } = useDatabases(root);
  const { value: tables } = useRead<{ name: string; count: number | null }[]>(`brisa:${kind}`, id, () => (kind === "krv" ? krvTables(id) : lite.liteTables(id)));
  const folder = acts[kind].queries(root);
  useEffect(() => void refreshQueries(folder).catch(fail), [folder]);
  const wanted = filter.trim().toLowerCase(), fits = (o: { name: string }) => o.name.toLowerCase().includes(wanted);
  return (
    <>
      {(queries[folder] ?? []).filter(fits).map((q) => <QueryRow key={q.name} q={{ connection: folder, ...q }} what={acts[kind].word.toLowerCase()} depth={1} onMenu={onMenu} {...actions} />)}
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
function MysqlList({ root, id, connection, filter, onMenu, onTable, onCard, onOwn, ...actions }: Omit<FileListProps, "kind"> & { connection: string; /** Opens a table in a card of its own. */ onCard: (table: string) => void; onOwn: (q: Place) => void }) {
  const { queries } = useDatabases(root);
  const { value: tables } = useMysql(id, () => my.myTables(id));
  const folder = my.queriesIn(root);
  useEffect(() => void refreshQueries(folder).catch(fail), [folder]);
  useEffect(() => void refreshQueries(connection).catch(fail), [connection]);
  const wanted = filter.trim().toLowerCase(), fits = (o: { name: string }) => o.name.toLowerCase().includes(wanted);
  return (
    <>
      {(queries[folder] ?? []).filter(fits).map((q) => <QueryRow key={q.name} q={{ connection: folder, ...q }} depth={1} onMenu={onMenu} {...actions} />)}
      {/* Those of the connection, which are only on this computer. */}
      {(queries[connection] ?? []).filter(fits).map((q) => <QueryRow key={`${q.schema} ${q.name}`} q={{ connection, ...q }} depth={1} onMenu={onMenu} {...actions} onOpen={onOwn} />)}
      {tables?.filter(fits).map((t) => (
        <Row key={t.name} depth={1} onClick={() => onTable(t.name)} onMenu={(e) => onMenu(e, [{ label: "Show Rows", run: () => onTable(t.name) }, { label: "Open in a Card", run: () => onCard(t.name) }, { label: "Copy Name", run: () => void navigator.clipboard.writeText(t.name) }])}>
          {icons.table}
          <span>{t.name}</span>
          <span className="hint">{t.view ? "view" : t.about ? about(t.count) : t.count}</span>
        </Row>
      ))}
    </>
  );
}

type QueryRowProps = { q: Place; what?: string; depth: number; onMenu: Menu } & Pick<SchemasProps, "onOpen" | "onRename" | "onDelete">;

export function QueryRow({ q, what = "query", depth, onMenu, onOpen, onRename, onDelete }: QueryRowProps) {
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
