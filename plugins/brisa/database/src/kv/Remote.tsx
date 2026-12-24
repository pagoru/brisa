/** Opens a Deno KV database of another place: a file, or a remote one, such as one of Deno Deploy. */
import { open } from "@tauri-apps/plugin-dialog";
import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { Keep } from "@brisa/parts/database/api";
import { failure, said } from "@brisa/parts/database/format";
import { KeepSelect, useNoKeychain } from "@brisa/parts/database/Keep";
import { fail } from "../krv/use";
import { kvChoose, kvToken } from "./api";

/** Asks for a file, and opens it. Any name: many have no extension. */
export async function openFileOf(root: string, onChoose: (id: string) => void) {
  const path = await open({ multiple: false, title: "Open a Deno KV database" });
  if (path) await kvChoose(root, { path: String(path) }).then(onChoose, fail);
}

export function Remote({ root, onChoose, onClose }: { root: string; onChoose: (id: string) => void; onClose: () => void }) {
  const [url, setUrl] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const noKeychain = useNoKeychain();
  const [keep, setKeep] = useState<Keep>("keychain");
  const start = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const token = String(new FormData(e.currentTarget).get("token") ?? "");
    setBusy(true);
    setError("");
    try {
      onChoose(await kvChoose(root, { url, secrets: { token }, keep: noKeychain && keep === "keychain" ? "none" : keep }));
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
        <label>Token <input name="token" type="password" autoComplete="off" placeholder="Of Deno Deploy" /></label>
        <label>Save it <KeepSelect value={keep} noKeychain={noKeychain} onChange={setKeep} /></label>
        <span className="hint">It opens read only. Its Settings change that.</span>
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="buttons">
          <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!url || busy}>{busy ? "Connecting…" : "Connect"}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

export function TokenForm({ id, asked, onDone }: { id: string; /** It cannot be opened without it. */ asked?: boolean; onDone: () => void }) {
  const noKeychain = useNoKeychain();
  const [keep, setKeep] = useState<Keep>("keychain");
  const [busy, setBusy] = useState(false);
  const start = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    await kvToken(id, String(new FormData(form).get("token") ?? ""), noKeychain && keep === "keychain" ? "none" : keep).then(() => (form.reset(), onDone()), fail);
    setBusy(false);
  };
  return (
    <form className="krv-secrets" onSubmit={(e) => void start(e)}>
      <label>Token <input name="token" type="password" required autoComplete="off" placeholder={asked ? "Access token of Deno Deploy" : "Unchanged"} /></label>
      <label>Save it <KeepSelect value={keep} noKeychain={noKeychain} onChange={setKeep} /></label>
      <div className="db-buttons"><button className="db-button main" disabled={busy}>{asked ? "Open" : "Save"}</button></div>
    </form>
  );
}
