/** One bucket: its files, the folders of the project that are kept in step with it, and its own settings. */
import type { DockviewPanelApi } from "dockview-react";
import { useState } from "react";
import { chevron, icons } from "@brisa/parts/icons";
import type { Connection, Place } from "./api";
import { BucketDetails } from "./BucketDetails";
import { Files } from "./Files";
import { size } from "./format";
import { hostOf, STAGES } from "./kinds";
import { recipeOf, rightsIn } from "./rights";
import { StageMark, useMe } from "./S3Card";
import { Sync } from "./Sync";
import { dismiss, stop, useTransfers } from "./transfers";
import { changed, type Panels } from "./use";

const TABS = { files: "Files", sync: "Sync", bucket: "Bucket" };
export type Tab = keyof typeof TABS;
type Props = {
  card: DockviewPanelApi;
  connection: Connection;
  all: Connection[];
  start: Place & { tab?: Tab };
  narrow: boolean;
  panels: Panels;
  onPanels: (part: Partial<Panels>) => void;
  onBack?: () => void;
  onSetup: () => void;
  onDelete: () => void;
};

export function BucketPage({ card, connection: c, all, start, narrow, panels, onPanels, onBack, onSetup, onDelete }: Props) {
  const [tab, setTab] = useState<Tab>(start.tab ?? "files");
  // What the keys may do here, when that is not everything.
  const who = useMe(c), rights = who?.policies.length ? rightsIn([who.policies[0]], start.bucket, who.policies[1] ? [who.policies[1]] : undefined) : undefined;
  const less = rights?.length === 1 && !(rights[0].read && rights[0].write && rights[0].remove) ? recipeOf(rights[0]) : undefined;
  const looks = !!rights && !rights.some((g) => g.write || g.remove);
  const toggle = (panel: "left" | "right", label: string, icon: React.ReactNode) => (
    <button className="kd-small kp-panel" aria-pressed={panels[panel]} disabled={panel === "right" && tab !== "files"} title={`${panels[panel] ? "Hide" : "Show"} ${label}`} aria-label={label} onClick={() => onPanels({ [panel]: !panels[panel] })}>{icon}</button>
  );
  return (
    <div className="kp">
      <div className="db-bar kp-tabs" role="tablist">
        {onBack && <button className="kd-history" onClick={onBack}><span className="kp-back">{chevron(false)}</span>Buckets</button>}
        {Object.entries(TABS).map(([name, label]) => <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name as Tab)}>{label}</button>)}
        <span className="db-gap" />
        <StageMark c={c} />
        {c.readOnly ? <span className="hint">read only</span> : less && <button className="kd-inline krv-link" title={less.about} onClick={() => setTab("bucket")}>{less.name}</button>}
        <span className="hint db-cut s3-host">{c.stage !== "local" && c.name === STAGES[c.stage] ? hostOf(c) : `${c.name}, ${hostOf(c)}`}</span>
        <button title="The settings of this connection" onClick={onSetup}>Settings</button>
        <button className="kd-small kp-panel" title="Refresh" aria-label="Refresh" onClick={() => changed(c.id)}>{icons.reload}</button>
        {!onBack && toggle("left", "the list of buckets", icons.panelLeft)}
        {!narrow && toggle("right", "the details of a file", icons.panelRight)}
      </div>
      <div className="db-part" hidden={tab !== "files"}><Files card={card} c={c} cannot={looks ? "These keys may not change anything here." : ""} all={all} start={start} details={panels.right} grid={panels.grid} narrow={narrow} shown={tab === "files"} onGrid={(grid) => onPanels({ grid })} /></div>
      {tab === "sync" && <Sync c={c} bucket={start.bucket} />}
      {tab === "bucket" && <BucketDetails c={c} bucket={start.bucket} onDelete={onDelete} />}
      <Transfers />
    </div>
  );
}

function Transfers() {
  const all = useTransfers();
  if (!all.length) return null;
  return (
    <div className="s3-transfers">
      {all.map((t) => (
        <div key={t.job} className={`s3-transfer ${t.state}`}>
          <span className="s3-what"><span>{t.label}</span><span className="hint db-cut">{t.state === "failed" ? t.error : t.state === "cancelled" ? `Stopped after ${t.doneFiles} of ${t.files}` : t.state === "done" ? "Done" : t.now}</span></span>
          <progress max={t.total || 1} value={t.state === "done" ? t.total || 1 : t.bytes} aria-label={t.label} />
          <span className="hint s3-num">{size(Math.min(t.bytes, t.total))} of {size(t.total)}</span>
          {t.state === "running" ? <button className="db-button" onClick={() => stop(t.job)}>Stop</button> : <button className="db-button" onClick={() => dismiss(t.job)}>Close</button>}
        </div>
      ))}
    </div>
  );
}
