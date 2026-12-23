/** An SQLite database inside the Database card: its tables with their rows and queries, its backups and its test. */
import { useState } from "react";
import { chevron, icons } from "../../icons";
import { changed, liteCopy, liteForget, liteKeep, liteProject, liteTables } from "./api";
import { Backups } from "./Backups";
import { Diagram, type Wanted } from "./Diagram";
import { Options } from "./Options";
import { Test } from "./Test";
import { fail, useLite, type Panels } from "./use";
import "../krv/krv.css";
import "../krv/diagram.css";
import "./sqlite.css";

const TABS = { tables: "Tables", backups: "Backups", test: "Test", options: "Settings" };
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
};

export function SqlitePage({ id, wanted, panels, onPanels, onChoose, onDraft, onBack }: Props) {
  const { value: project, error } = useLite(id, () => liteProject(id));
  const { value: tables } = useLite(id, () => liteTables(id));
  const [tab, setTab] = useState<Tab>("tables");
  const [own, setOwn] = useState<Wanted>();
  const [seen, setSeen] = useState(0);
  // Asked for in the list: it is on the first tab.
  if (wanted && wanted.turn !== seen) setSeen(wanted.turn), setTab(wanted.options ? "options" : "tables");
  const back = onBack && <button className="kd-history" onClick={onBack}><span className="kp-back">{chevron(false)}</span>Databases</button>;
  const toggle = (panel: keyof Panels, label: string, disabled = false) => (
    <button className="kd-small kp-panel" aria-pressed={panels[panel]} disabled={disabled} title={`${panels[panel] ? "Hide" : "Show"} ${label}`} aria-label={label} onClick={() => onPanels({ [panel]: !panels[panel] })}>{panel === "left" ? icons.panelLeft : icons.panelBottom}</button>
  );
  const left = !onBack && toggle("left", "the list of databases");
  if (error) return <div className="kp"><div className="db-bar">{back}<span className="db-gap" />{left}</div><div className="db-error">{error}</div></div>;
  if (!project) return <div className="kp"><div className="db-bar">{back}<span className="db-gap" />{left}</div><div className="db-note">Opening the database…</div></div>;
  const copy = async (then?: (id: string) => Promise<unknown>, backup?: string) => {
    try {
      const made = await liteCopy(id, backup);
      await then?.(made);
      changed(made);
      onChoose(made);
    } catch (e) {
      fail(e);
    }
  };
  return (
    <div className="kp">
      <div className="db-bar kp-tabs" role="tablist">
        {back}
        {Object.entries(TABS).filter(([name]) => name !== "options" || !project.copy).map(([name, label]) => <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name as Tab)}>{label}</button>)}
        <span className="db-gap" />
        <span className="hint db-cut">{project.copy ? `Copy of ${project.copy}` : project.options.name || project.database}{project.options.readOnly && ", read only"}{project.host && ` on ${project.host}`}</span>
        {!project.copy && <button disabled={!project.database} title="A copy where nothing can go wrong" onClick={() => void copy()}>Try on a Copy</button>}
        {left}
        {toggle("bottom", "the rows and the queries", tab !== "tables")}
      </div>
      {project.copy && (
        <div className="krv-pending kp-copy">
          <span>This is a copy. Nothing here changes {project.copy} or the files of the project.</span>
          <div className="kd-buttons">
            {project.ahead && <button className="db-button main" title="Writes its migrations to the project. Its rows stay here." onClick={() => void liteKeep(id).then((of) => (changed(of), onChoose(of)), fail)}>Keep the Tables</button>}
            <button className="db-button" onClick={() => void liteForget(id).then(() => (changed(id), onChoose("")), fail)}>Delete Copy</button>
          </div>
        </div>
      )}
      <div className="db-part" hidden={tab !== "tables"}>
        <Diagram bottom={panels.bottom} onBottom={(bottom) => onPanels({ bottom })} id={id} project={project} tables={tables} wanted={own && own.turn > (wanted?.turn ?? 0) ? own : wanted} onChoose={onChoose} onDraft={onDraft} />
      </div>
      {tab === "backups" && <Backups id={id} project={project} onCopy={(b) => void copy(undefined, b)} onOptions={() => setTab("options")} />}
      {tab === "options" && <Options id={id} project={project} onChoose={onChoose} />}
      {tab === "test" && <Test id={id} project={project} tables={tables ?? []} onCopy={copy} onRow={(table, where) => { setOwn({ turn: Date.now(), table, where }); setTab("tables"); }} />}
    </div>
  );
}
