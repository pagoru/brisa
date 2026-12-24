/** What is left to have the connections in every project and on every computer. Each is asked once. */
import { useState } from "react";
import { showSettings } from "@brisa/parts/project";
import { useSync } from "@brisa/parts/sync/store";
import type { Connection } from "./api";
import { names } from "./kinds";

const HIDDEN = "brisa:s3-sync-offers-hidden";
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
  const here = all.filter((c) => c.where === "here" && !hidden.includes(c.id));
  if (here.length) return (
    <div className="db-connect s3-spread">
      <span>Every project on this computer has <b>{names(here)}</b>. For your other computers, Brisa can copy the keys from .env and encrypt them with a password that you choose. They ask for the same one.</span>
      <div className="db-buttons">
        <button className="db-button main" disabled={busy} onClick={() => (setBusy(true), void onSpread(here).finally(() => setBusy(false)))}>Use on All Computers</button>
        <button className="db-button" disabled={busy} onClick={() => hide(here.map((c) => c.id))}>Not Now</button>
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
