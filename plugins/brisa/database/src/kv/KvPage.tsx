/** A plain Deno KV database inside the Database card: its entries and calls, its backups, its test and its settings. */
import { useRef, useState } from "react";
import { chevron, icons } from "@brisa/parts/icons";
import { useSettings } from "@brisa/parts/settings/store";
import { changed } from "../krv/api";
import { fail, useKrv, useRefresh, type Panels } from "../krv/use";
import { isRemote, kvCopy, kvForget, kvInfo, kvRefresh, kvTree, kvVersion } from "./api";
import { Backups } from "./Backups";
import { Keys, type Wanted } from "./Keys";
import { Options } from "./Options";
import { TokenForm } from "./Remote";
import { Test } from "./Test";
import { refresh } from "./use";
import "@brisa/parts/database/krv/krv.css";
import "@brisa/parts/database/krv/diagram.css";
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
  /** Asks again what its setup did, or for a new one. */
  onSetup: (fresh?: boolean) => void;
};

export function KvPage({ id, wanted, panels, onPanels, onChoose, onPrefix, onBack, onSetup }: Props) {
  const { value: project, error, locked } = useKrv(id, () => kvInfo(id));
  const { value: tree } = useKrv(id, () => kvTree(id, "[]"));
  const { values } = useSettings();
  const page = useRef<HTMLDivElement>(null);
  // Each look at a remote one reads it over the network, so only when its own settings say so.
  useRefresh(id, project?.options.refresh ?? (isRemote(id) || !project ? 0 : values["database.kv.refresh"]), isRemote(id), () => !!page.current?.getClientRects().length, kvVersion, kvRefresh);
  const [reading, setReading] = useState(false);
  const [tab, setTab] = useState<Tab>("keys");
  const [own, setOwn] = useState<Wanted>();
  const [seen, setSeen] = useState(0);
  if (wanted && wanted.turn !== seen) setSeen(wanted.turn), setTab(wanted.options ? "options" : "keys");
  const back = onBack && <button className="kd-history" onClick={onBack}><span className="kp-back">{chevron(false)}</span>Databases</button>;
  const toggle = (panel: "left" | "bottom", label: string, disabled = false) => (
    <button className="kd-small kp-panel" aria-pressed={panels[panel]} disabled={disabled} title={`${panels[panel] ? "Hide" : "Show"} ${label}`} aria-label={label} onClick={() => onPanels({ [panel]: !panels[panel] })}>{panel === "left" ? icons.panelLeft : icons.panelBottom}</button>
  );
  const left = !onBack && toggle("left", "the list of databases");
  const again = <button className="kd-small kp-panel" disabled={reading} title="Refresh: reads the database and its calls again" aria-label="Refresh" onClick={() => { setReading(true); void refresh(id).finally(() => setReading(false)); }}>{icons.reload}</button>;
  if (locked) return <div className="kp"><div className="db-bar">{back}<span className="db-gap" />{left}</div><div className="kp-page"><p>This database needs its access token.</p><TokenForm id={id} asked onDone={() => changed(id)} /></div></div>;
  if (error) return <div className="kp"><div className="db-bar">{back}<span className="db-gap" />{again}{left}</div><div className="db-error">{error}</div><div className="kp-page"><button className="db-button" onClick={() => onSetup()}>Set Up…</button></div></div>;
  if (!project) return <div className="kp"><div className="db-bar">{back}<span className="db-gap" />{left}</div><div className="db-note">Opening the database…</div></div>;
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
    <div className="kp" ref={page}>
      <div className="db-bar kp-tabs" role="tablist">
        {back}
        {Object.entries(TABS).filter(([name]) => name !== "options" || !project.copy).map(([name, label]) => <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name as Tab)}>{label}</button>)}
        <span className="db-gap" />
        <span className="hint db-cut">{project.copy ? `Copy of ${project.copy}` : project.options.name || project.database}{project.options.readOnly && ", read only"}</span>
        {!project.copy && <button disabled={!project.database} title={project.remote ? "Reads all of it into a file on this computer" : "A copy where nothing can go wrong"} onClick={() => void copy()}>Try on a Copy</button>}
        {again}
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
        <Keys id={id} project={project} nodes={tree?.nodes ?? []} wanted={own && own.turn > (wanted?.turn ?? 0) ? own : wanted} bottom={panels.bottom} onBottom={(bottom) => onPanels({ bottom })} onChoose={onChoose} onPrefix={onPrefix} onNew={() => onSetup(true)} />
      </div>
      {tab === "backups" && <Backups id={id} project={project} onCopy={(b) => void copy(undefined, b)} onOptions={() => setTab("options")} />}
      {tab === "options" && <Options id={id} project={project} onChoose={onChoose} />}
      {tab === "test" && <Test id={id} project={project} nodes={tree?.nodes ?? []} onCopy={copy} onEntry={(key) => { setOwn({ turn: Date.now(), key }); setTab("keys"); }} />}
    </div>
  );
}
