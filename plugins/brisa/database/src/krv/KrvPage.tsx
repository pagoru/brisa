/** A Deno KRV database inside the Database card: its tables with their rows and calls, its backups and its test. */
import { useRef, useState } from "react";
import { chevron, icons } from "@brisa/parts/icons";
import { useSettings } from "@brisa/parts/settings/store";
import { changed, isRemote, krvCopy, krvForget, krvKeep, krvProject, krvTables } from "./api";
import { Backups } from "./Backups";
import { SecretsForm } from "./Databases";
import { Diagram, type Wanted } from "./Diagram";
import { Migrations } from "./Migrations";
import { Options } from "./Options";
import { Test } from "./Test";
import { fail, refresh, useKrv, useRefresh, type Panels } from "./use";
import "@brisa/parts/database/krv/krv.css";
import "@brisa/parts/database/krv/diagram.css";

const TABS = { tables: "Tables", data: "Data", migrations: "Migrations", backups: "Backups", test: "Test", options: "Settings" };
type Tab = keyof typeof TABS;
type Props = {
  id: string;
  wanted?: Wanted;
  panels: Panels;
  onPanels: (part: Partial<Panels>) => void;
  onChoose: (id: string) => void;
  /** How many changes of the tables are not applied. */
  onDraft: (count: number) => void;
  /** To the list, where there is no room for both. */
  onBack?: () => void;
  /** Asks again what its setup did. */
  onSetup: () => void;
};

export function KrvPage({ id, wanted, panels, onPanels, onChoose, onDraft, onBack, onSetup }: Props) {
  const { value: project, error, locked } = useKrv(id, () => krvProject(id));
  const { value: tables } = useKrv(id, () => krvTables(id));
  const { values } = useSettings();
  const page = useRef<HTMLDivElement>(null);
  // Each look at a remote one reads it over the network, so only when its own settings say so.
  useRefresh(id, project?.options.refresh ?? (isRemote(id) || !project ? 0 : values["database.krv.refresh"]), isRemote(id), () => !!page.current?.getClientRects().length);
  const [tab, setTab] = useState<Tab>(panels.view);
  const [own, setOwn] = useState<Wanted>();
  const [reading, setReading] = useState(false);
  const [seen, setSeen] = useState(0);
  // Asked for in the list: it is on the first tabs, the one that was used last.
  if (wanted && wanted.turn !== seen) setSeen(wanted.turn), setTab(wanted.options ? "options" : panels.view);
  const back = onBack && <button className="kd-history" onClick={onBack}><span className="kp-back">{chevron(false)}</span>Databases</button>;
  const toggle = (panel: "left" | "bottom", label: string, disabled = false) => (
    <button className="kd-small kp-panel" aria-pressed={panels[panel]} disabled={disabled} title={`${panels[panel] ? "Hide" : "Show"} ${label}`} aria-label={label} onClick={() => onPanels({ [panel]: !panels[panel] })}>{panel === "left" ? icons.panelLeft : icons.panelBottom}</button>
  );
  const again = <button className="kd-small kp-panel" disabled={reading} title="Refresh: reads the database, its files and its migrations again" aria-label="Refresh" onClick={() => { setReading(true); void refresh(id).finally(() => setReading(false)); }}>{icons.reload}</button>;
  const left = !onBack && toggle("left", "the list of databases");
  if (locked) return (
    <div className="kp">
      <div className="db-bar">{back}<span className="db-gap" />{left}</div>
      <div className="kp-page"><p>{isRemote(id) ? "This database needs its access token." : "The key and the pepper of this database have to be typed."}</p><SecretsForm id={id} asked onDone={() => changed(id)} /></div>
    </div>
  );
  if (error) return <div className="kp"><div className="db-bar">{back}<span className="db-gap" />{again}{left}</div><div className="db-error">{error}</div><div className="kp-page"><button className="db-button" onClick={onSetup}>Set Up…</button></div></div>;
  if (!project) return <div className="kp"><div className="db-bar">{back}<span className="db-gap" />{left}</div><div className="db-note">Opening the database…</div></div>;
  const behind = project.migrations.filter((m) => m.at === null).length;
  const copy = async (then?: (id: string) => Promise<unknown>, backup?: string) => {
    try {
      const made = await krvCopy(id, backup);
      await then?.(made);
      changed(made);
      onChoose(made);
    } catch (e) {
      fail(e);
    }
  };
  return (
    <div className="kp" ref={page}>
      <div className="db-bar kp-tabs" role="tablist">
        {back}
        {Object.entries(TABS).filter(([name]) => name !== "options" || !project.copy).map(([name, label]) => <button key={name} role="tab" aria-selected={tab === name} title={name === "data" ? "The rows and the code, without the diagram" : undefined} onClick={() => { setTab(name as Tab); if (name === "tables" || name === "data") onPanels({ view: name }); }}>{label}{name === "migrations" && behind > 0 && <span className="kp-count" title={`${behind} to run`}>{behind}</span>}</button>)}
        <span className="db-gap" />
        <span className="hint db-cut">{project.copy ? `Copy of ${project.copy}` : project.options.name || project.database}{project.options.readOnly && ", read only"}</span>
        {!project.copy && <button disabled={!project.database || project.loose} title="A copy where nothing can go wrong" onClick={() => void copy()}>Try on a Copy</button>}
        {again}
        {left}
        {toggle("bottom", "the rows and the code", tab !== "tables")}
      </div>
      {project.copy && (
        <div className="krv-pending kp-copy">
          <span>This is a copy. Nothing here changes {project.copy} or the files of the project.</span>
          <div className="kd-buttons">
            {project.ahead && <button className="db-button main" title="Writes its tables and migrations to the project. Its rows stay here." onClick={() => void krvKeep(id).then((of) => (changed(of), onChoose(of)), fail)}>Keep the Tables</button>}
            <button className="db-button" onClick={() => void krvForget(id).then(() => (changed(id), onChoose("")), fail)}>Delete Copy</button>
          </div>
        </div>
      )}
      <div className="db-part" hidden={tab !== "tables" && tab !== "data"}>
        <Diagram data={panels.view === "data"} bottom={panels.bottom} onBottom={(bottom) => onPanels({ bottom })} id={id} project={project} tables={tables} wanted={own && own.turn > (wanted?.turn ?? 0) ? own : wanted} onChoose={onChoose} onDraft={onDraft} onSetup={onSetup} onMigrations={() => setTab("migrations")} />
      </div>
      {tab === "migrations" && <Migrations id={id} project={project} />}
      {tab === "backups" && <Backups id={id} project={project} onCopy={(b) => void copy(undefined, b)} onOptions={() => setTab("options")} />}
      {tab === "options" && <Options id={id} project={project} onChoose={onChoose} />}
      {tab === "test" && <Test id={id} project={project} tables={tables ?? []} onCopy={copy} onRow={(table, where) => { setOwn({ turn: Date.now(), table, where }); setTab(panels.view); }} />}
    </div>
  );
}
