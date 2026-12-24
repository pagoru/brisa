/** What is left to have the connections in every project and on every computer. Each is asked once. */
import { useState } from "react";
import { showSettings } from "../project";
import { useSync } from "../sync/store";
import type { Connection } from "./api";
import { hereOnly, names } from "./kinds";

const HIDDEN = "brisa:s3-offers-hidden";
const SYNC = "sync";

export function Offers({ all, onSpread }: { all: Connection[]; onSpread: (some: Connection[]) => Promise<void> }) {
  const [hidden, setHidden] = useState<string[]>(() => JSON.parse(localStorage.getItem(HIDDEN) ?? "[]"));
  const [busy, setBusy] = useState(false);
  const syncs = useSync().enabled;
  const hide = (ids: string[]) => {
    const next = [...new Set([...hidden, ...ids])];
    localStorage.setItem(HIDDEN, JSON.stringify(next));
    setHidden(next);
  };
  const here = hereOnly(all).filter((c) => !hidden.includes(c.id));
  if (here.length) return (
    <div className="db-connect s3-spread">
      <span><b>{names(here)}</b> {here.length === 1 ? "works" : "work"} only in this project. Brisa can copy the keys from .env and encrypt them with a password that you choose. Every project then has {here.length === 1 ? "it" : "them"}, and so do your other computers, with the same password.</span>
      <div className="db-buttons">
        <button className="db-button main" disabled={busy} onClick={() => (setBusy(true), void onSpread(here).finally(() => setBusy(false)))}>Use Everywhere</button>
        <button className="db-button" disabled={busy} onClick={() => hide(here.map((c) => c.id))}>Keep Here</button>
      </div>
    </div>
  );
  if (syncs || hidden.includes(SYNC) || !all.some((c) => c.where === "all" && c.keep === "synced")) return null;
  return (
    <div className="db-connect s3-spread">
      <span>Settings sync is off, so your other computers do not have these connections yet.</span>
      <div className="db-buttons">
        <button className="db-button main" onClick={() => showSettings("sync")}>Turn On Sync…</button>
        <button className="db-button" onClick={() => hide([SYNC])}>Not Now</button>
      </div>
    </div>
  );
}
