/** Opens another database: a file or a remote one. What was opened is kept on this computer, not in the project. */
import { open } from "@tauri-apps/plugin-dialog";
import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { Keep } from "../api";
import { failure, said } from "../format";
import { KeepSelect, useNoKeychain } from "../Keep";
import { krvChoose, type KrvChoice } from "./api";
import { fail } from "./use";

/** Asks for a file, and opens it. */
export async function openFileOf(id: string, onChoose: (id: string) => void) {
  const path = await open({ multiple: false, title: "Open a Deno KV database", filters: [{ name: "Deno KV", extensions: ["db", "sqlite", "sqlite3"] }] });
  if (path) await krvChoose(id, { path: String(path) }).then((c) => onChoose(c.id), fail);
}

export function Remote({ id, onChoose, onClose }: { id: string; onChoose: (id: string) => void; onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const noKeychain = useNoKeychain();
  const [keep, setKeep] = useState<Keep>("keychain");
  const start = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget), text = (name: string) => String(data.get(name) ?? "");
    setBusy(true);
    setError("");
    try {
      const choice: KrvChoice = { url, token: text("token"), key: text("key"), pepper: text("pepper") };
      onChoose((await krvChoose(id, choice)).id);
    } catch (e) {
      setError(said(failure(e)));
      setBusy(false);
    }
  };
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="dialog krv-dialog" onKeyDown={(e) => e.key === "Escape" && !busy && onClose()} onSubmit={(e) => void start(e)}>
        <strong>Remote database</strong>
        <label>Address <input autoFocus required value={url} spellCheck={false} placeholder="https://api.deno.com/databases/…/connect" onChange={(e) => setUrl(e.target.value.trim())} /></label>
        <label>Token <input name="token" type="password" autoComplete="off" placeholder="Access token of Deno Deploy" /></label>
        <label>Key <input name="key" type="password" autoComplete="off" placeholder="KRV_KEY, for encrypted fields" /></label>
        <label>Pepper <input name="pepper" type="password" autoComplete="off" placeholder="KRV_PEPPER, for passwords" /></label>
        <label>Save them <KeepSelect value={keep} noKeychain={noKeychain} onChange={setKeep} /></label>
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="buttons">
          <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy || !url}>{busy ? "Connecting…" : "Connect"}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
