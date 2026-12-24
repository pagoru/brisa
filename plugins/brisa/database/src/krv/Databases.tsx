/** Opens another database: a file or a remote one. What was opened is kept on this computer, not in the project. */
import { open } from "@tauri-apps/plugin-dialog";
import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { Keep } from "@brisa/parts/database/api";
import { failure, said } from "@brisa/parts/database/format";
import { KeepSelect, useNoKeychain } from "@brisa/parts/database/Keep";
import { isRemote, krvChoose, krvSecrets, krvSet, type KrvChoice } from "./api";
import { fail } from "./use";

/** Asks for a file, and opens it. Any name: many have no extension. */
export async function openFileOf(root: string, onChoose: (id: string) => void) {
  const path = await open({ multiple: false, title: "Open a Deno KV database" });
  if (path) await krvChoose(root, { path: String(path) }).then((c) => onChoose(c.id), fail);
}

export function Remote({ root, onChoose, onClose }: { root: string; onChoose: (id: string) => void; onClose: () => void }) {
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
      const choice: KrvChoice = { url, secrets: { token: text("token"), key: text("key"), pepper: text("pepper") }, keep: noKeychain && keep === "keychain" ? "none" : keep };
      onChoose((await krvChoose(root, choice)).id);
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

/** The key, the pepper and the token of a database that were typed, or have to be. */
export function SecretsForm({ id, asked, onDone }: { id: string; /** It cannot be opened without them. */ asked?: boolean; onDone: () => void }) {
  const remote = isRemote(id), old = asked ? "" : "Unchanged";
  const noKeychain = useNoKeychain();
  const [keep, setKeep] = useState<Keep>("keychain");
  const [busy, setBusy] = useState(false);
  const start = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, data = new FormData(form), text = (name: string) => String(data.get(name) ?? "");
    setBusy(true);
    await krvSecrets(id, { token: text("token"), key: text("key"), pepper: text("pepper") }, noKeychain && keep === "keychain" ? "none" : keep).then(() => (form.reset(), onDone()), fail);
    setBusy(false);
  };
  return (
    <form className="krv-secrets" onSubmit={(e) => void start(e)}>
      {remote && <label>Token <input name="token" type="password" autoComplete="off" placeholder={old || "Access token of Deno Deploy"} /></label>}
      <label>Key <input name="key" type="password" autoComplete="off" placeholder={old || "For encrypted fields"} /></label>
      <label>Pepper <input name="pepper" type="password" autoComplete="off" placeholder={old || "For passwords"} /></label>
      <label>Save them <KeepSelect value={keep} noKeychain={noKeychain} onChange={setKeep} /></label>
      <div className="db-buttons">
        <button className="db-button main" disabled={busy}>{asked ? "Open" : "Save"}</button>
        {asked && !remote && <button type="button" className="db-button" onClick={() => void krvSet(id, { secrets: "file" }).then(onDone, fail)}>Use Its .secrets File</button>}
      </div>
    </form>
  );
}
