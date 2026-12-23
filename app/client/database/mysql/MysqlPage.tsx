/** A MySQL database inside the Database card: its tables with their rows and queries, its backups, its test and its server. */
import { useRef, useState, type FormEvent } from "react";
import { ContextMenu, NameDialog, type MenuAt, type Question } from "../../git/popups";
import { chevron, icons } from "../../icons";
import { useProject } from "../../project";
import { useSettings } from "../../settings/store";
import type { Keep } from "../api";
import { failure, said } from "../format";
import { KeepSelect } from "../Keep";
import { changed, myCopy, myForget, myKeep, myOpen, myOther, myProject, myTables, queriesIn, type MyProject } from "./api";
import { Backups } from "./Backups";
import { Diagram, type Wanted } from "./Diagram";
import { Migrations } from "./Migrations";
import { Options } from "./Options";
import { Server } from "./Server";
import { SureProvider } from "./sure";
import { Test } from "./Test";
import { ENVS, fail, refresh, useMysql, useRefresh, type Panels } from "./use";
import "../krv/krv.css";
import "../krv/diagram.css";
import "./mysql.css";

const TABS = { tables: "Tables", data: "Data", migrations: "Migrations", backups: "Backups", test: "Test", server: "Server", options: "Settings" };
type Tab = keyof typeof TABS;
type Props = {
  id: string;
  wanted?: Wanted;
  panels: Panels;
  onPanels: (part: Partial<Panels>) => void;
  onChoose: (id: string) => void;
  /** The form of its connection. */
  onEdit: () => void;
  /** How many changes of the tables are not applied. */
  onDraft: (count: number) => void;
  /** To the list, where there is no room for both. */
  onBack?: () => void;
  /** Asks again what its setup did. */
  onSetup: () => void;
};

export function MysqlPage({ id, wanted, panels, onPanels, onChoose, onEdit, onDraft, onBack, onSetup }: Props) {
  const { root } = useProject();
  const { value: project, error } = useMysql(id, () => myProject(root, id));
  const { value: tables } = useMysql(id, () => myTables(id));
  const { values } = useSettings();
  const page = useRef<HTMLDivElement>(null);
  // Each look asks the server, so one that others use too is only read again when its own settings say so.
  useRefresh(id, !project || project.locked ? 0 : project.options.refresh ?? (project.options.env === "local" ? values["database.mysql.refresh"] : 0), () => !!page.current?.getClientRects().length);
  const [tab, setTab] = useState<Tab>(panels.view);
  const [reading, setReading] = useState(false);
  const [own, setOwn] = useState<Wanted>();
  const [seen, setSeen] = useState(0);
  const [menu, setMenu] = useState<MenuAt>();
  const [question, setQuestion] = useState<Question>();
  // Asked for in the list: it is on the first tabs, the one that was used last.
  if (wanted && wanted.turn !== seen) setSeen(wanted.turn), setTab(wanted.options ? "options" : panels.view);
  const back = onBack && <button className="kd-history" onClick={onBack}><span className="kp-back">{chevron(false)}</span>Databases</button>;
  const toggle = (panel: "left" | "bottom", label: string, disabled = false) => (
    <button className="kd-small kp-panel" aria-pressed={panels[panel]} disabled={disabled} title={`${panels[panel] ? "Hide" : "Show"} ${label}`} aria-label={label} onClick={() => onPanels({ [panel]: !panels[panel] })}>{panel === "left" ? icons.panelLeft : icons.panelBottom}</button>
  );
  const again = <button className="kd-small kp-panel" disabled={reading} title="Refresh: reads the database, its files and its migrations again" aria-label="Refresh" onClick={() => { setReading(true); void refresh(id, queriesIn(root)).finally(() => setReading(false)); }}>{icons.reload}</button>;
  const left = !onBack && toggle("left", "the list of databases");
  if (error) return <div className="kp"><div className="db-bar">{back}<span className="db-gap" />{again}{left}</div><div className="db-error">{error}</div><div className="kp-page"><button className="db-button" onClick={onSetup}>Set Up…</button></div></div>;
  if (!project) return <div className="kp"><div className="db-bar">{back}<span className="db-gap" />{left}</div><div className="db-note">Opening the database…</div></div>;
  if (project.locked) return (
    <div className="kp">
      <div className="db-bar">{back}<b className="db-cut my-title">{project.options.name || project.server.name}</b><span className="db-gap" />{left}</div>
      <Password id={id} project={project} />
    </div>
  );
  const behind = project.migrations.filter((m) => m.at === null).length;
  const pickDatabase = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect(), go = (name: string, create = false) => void myOther(id, name, create).then((to) => (changed(id), onChoose(to)), fail);
    setMenu({ x: r.left, y: r.bottom + 4, items: [
      { label: project.database, hint: "open", run: () => {} },
      ...project.others.map((name) => ({ label: name, run: () => go(name) })),
      "separator",
      { label: "New Database…", disabled: project.options.readOnly, run: () => setQuestion({ title: `New database on ${project.server.name}`, placeholder: "Its name", ok: "Create", run: (name) => go(name, true) }) },
    ] });
  };
  const copy = async (then?: (id: string) => Promise<unknown>, backup?: string) => {
    try {
      const made = await myCopy(id, backup);
      await then?.(made);
      changed(made);
      onChoose(made);
    } catch (e) {
      fail(e);
    }
  };
  return (
    <SureProvider project={project}>
    <div className="kp" ref={page}>
      <div className="db-bar kp-tabs" role="tablist">
        {back}
        {Object.entries(TABS).filter(([name]) => name !== "options" || !project.copy).map(([name, label]) => <button key={name} role="tab" aria-selected={tab === name} title={name === "data" ? "The rows and the queries, without the diagram" : undefined} onClick={() => { setTab(name as Tab); if (name === "tables" || name === "data") onPanels({ view: name }); }}>{label}{name === "migrations" && behind > 0 && <span className="kp-count" title={`${behind} to run`}>{behind}</span>}</button>)}
        <span className="db-gap" />
        {project.copy ? <span className="hint db-cut">Copy of {project.copy}</span> : (
          <>
            <span className={`my-env ${project.options.env}`} title={ENVS[project.options.env].about}>{ENVS[project.options.env].name}</span>
            <button className="kd-history" title={`The databases of ${project.server.host}`} onClick={pickDatabase}>{project.database} {chevron(true)}</button>
            {project.options.readOnly && <span className="hint">read only</span>}
          </>
        )}
        {!project.copy && <button title={project.options.env === "local" ? "A copy where nothing can go wrong" : "Copies it to the MySQL of this computer, where nothing can go wrong"} onClick={() => void copy()}>Try on a Copy</button>}
        {again}
        {left}
        {toggle("bottom", "the rows and the queries", tab !== "tables")}
      </div>
      {project.copy && (
        <div className="krv-pending kp-copy">
          <span>This is a copy. Nothing here changes {project.copy} or the files of the project.</span>
          <div className="kd-buttons">
            {project.ahead && <button className="db-button main" title="Writes its migrations to the project. Its rows stay here." onClick={() => void myKeep(id).then((of) => (changed(of), onChoose(of)), fail)}>Keep the Tables</button>}
            <button className="db-button" onClick={() => void myForget(id).then(() => (changed(id), onChoose("")), fail)}>Delete Copy</button>
          </div>
        </div>
      )}
      <div className="db-part" hidden={tab !== "tables" && tab !== "data"}>
        <Diagram data={panels.view === "data"} bottom={panels.bottom} onBottom={(bottom) => onPanels({ bottom })} id={id} project={project} tables={tables} wanted={own && own.turn > (wanted?.turn ?? 0) ? own : wanted} onDraft={onDraft} onMigrations={() => setTab("migrations")} />
      </div>
      {tab === "migrations" && <Migrations id={id} project={project} />}
      {tab === "backups" && <Backups id={id} project={project} onCopy={(b) => void copy(undefined, b)} onOptions={() => setTab("options")} />}
      {tab === "options" && <Options id={id} project={project} onChoose={onChoose} onEdit={onEdit} onClear={() => setOwn({ turn: Date.now(), clear: true })} />}
      {tab === "server" && <Server id={id} project={project} />}
      {tab === "test" && <Test id={id} project={project} tables={tables ?? []} onCopy={copy} onRow={(table, where) => { setOwn({ turn: Date.now(), table, where }); setTab(panels.view); }} />}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
    </div>
    </SureProvider>
  );
}

function Password({ id, project }: { id: string; project: MyProject }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [keep, setKeep] = useState<Keep>(project.server.keep);
  const { user, host } = project.server;
  const go = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    void myOpen(id, String(new FormData(e.currentTarget).get("password") ?? ""), keep).then(() => changed(id), (e) => setError(said(failure(e)))).finally(() => setBusy(false));
  };
  return (
    <div className="my-connect">
      <h3>Connect to {project.options.name || project.server.name}</h3>
      <p className="hint">{user}@{host}{project.server.ssh && `, through ${project.server.ssh.host}`}. Its password is not saved on this computer.</p>
      <form onSubmit={go}>
        <input name="password" type="password" autoFocus aria-label="Password" placeholder={`Password of ${user}`} />
        <KeepSelect value={keep} noKeychain="" onChange={setKeep} />
        <button className="db-button main" disabled={busy}>{busy ? "Connecting…" : "Connect"}</button>
      </form>
      {error && <div className="db-error">{error}</div>}
    </div>
  );
}
