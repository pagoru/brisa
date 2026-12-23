/** A plain Deno KV database inside the Database card: its entries and calls, its backups, its test and its settings. */
import { useState } from "react";
import { chevron, icons } from "../../icons";
import { changed } from "../krv/api";
import { fail, useKrv, type Panels } from "../krv/use";
import { kvCopy, kvForget, kvInfo, kvTree } from "./api";
import { Backups } from "./Backups";
import { Keys, type Wanted } from "./Keys";
import { Options } from "./Options";
import { Test } from "./Test";
import "../krv/krv.css";
import "../krv/diagram.css";
import "./kv.css";

const TABS = { keys: "Entries", backups: "Backups", test: "Test", options: "Settings" };
type Tab = keyof typeof TABS;
type Props = {
  id: string;
  wanted?: Wanted;
  panels: Panels;
  onPanels: (part: Partial<Panels>) => void;
  onChoose: (id: string) => void;
  onPrefix: (prefix: string) => void;
  /** To the list, where there is no room for both. */
  onBack?: () => void;
};

export function KvPage({ id, wanted, panels, onPanels, onChoose, onPrefix, onBack }: Props) {
  const { value: project, error } = useKrv(id, () => kvInfo(id));
  const { value: tree } = useKrv(id, () => kvTree(id, "[]"));
  const [tab, setTab] = useState<Tab>("keys");
  const [own, setOwn] = useState<Wanted>();
  const [seen, setSeen] = useState(0);
  if (wanted && wanted.turn !== seen) setSeen(wanted.turn), setTab(wanted.options ? "options" : "keys");
  const back = onBack && <button className="kd-history" onClick={onBack}><span className="kp-back">{chevron(false)}</span>Databases</button>;
  const toggle = (panel: keyof Panels, label: string, disabled = false) => (
    <button className="kd-small kp-panel" aria-pressed={panels[panel]} disabled={disabled} title={`${panels[panel] ? "Hide" : "Show"} ${label}`} aria-label={label} onClick={() => onPanels({ [panel]: !panels[panel] })}>{panel === "left" ? icons.panelLeft : icons.panelBottom}</button>
  );
  const left = !onBack && toggle("left", "the list of databases");
  if (error || !project) return <div className="kp"><div className="db-bar">{back}<span className="db-gap" />{left}</div>{error ? <div className="db-error">{error}</div> : <div className="db-note">Opening the database…</div>}</div>;
  const copy = async (then?: (id: string) => Promise<unknown>, backup?: string) => {
    try {
      const made = await kvCopy(id, backup);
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
        <span className="hint db-cut">{project.copy ? `Copy of ${project.copy}` : project.options.name || project.database}{project.options.readOnly && ", read only"}</span>
        {!project.copy && <button disabled={!project.database} title={project.remote ? "Reads all of it into a file on this computer" : "A copy where nothing can go wrong"} onClick={() => void copy()}>Try on a Copy</button>}
        {left}
        {toggle("bottom", "the entry and the code", tab !== "keys")}
      </div>
      {project.copy && (
        <div className="krv-pending kp-copy">
          <span>This is a copy. Nothing here changes {project.copy}.</span>
          <button className="db-button" onClick={() => void kvForget(id).then(() => (changed(id), onChoose("")), fail)}>Delete Copy</button>
        </div>
      )}
      <div className="db-part" hidden={tab !== "keys"}>
        <Keys id={id} project={project} nodes={tree?.nodes ?? []} wanted={own && own.turn > (wanted?.turn ?? 0) ? own : wanted} bottom={panels.bottom} onBottom={(bottom) => onPanels({ bottom })} onChoose={onChoose} onPrefix={onPrefix} />
      </div>
      {tab === "backups" && <Backups id={id} project={project} onCopy={(b) => void copy(undefined, b)} onOptions={() => setTab("options")} />}
      {tab === "options" && <Options id={id} project={project} onChoose={onChoose} />}
      {tab === "test" && <Test id={id} project={project} nodes={tree?.nodes ?? []} onCopy={copy} onEntry={(key) => { setOwn({ turn: Date.now(), key }); setTab("keys"); }} />}
    </div>
  );
}
