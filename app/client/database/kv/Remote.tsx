/** Opens a remote Deno KV database, such as one of Deno Deploy. */
import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { Keep } from "../api";
import { failure, said } from "../format";
import { KeepSelect, useNoKeychain } from "../Keep";
import { kvChoose } from "./api";

export function Remote({ onChoose, onClose }: { onChoose: (id: string) => void; onClose: () => void }) {
  const [url, setUrl] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const noKeychain = useNoKeychain();
  const [keep, setKeep] = useState<Keep>("keychain");
  const start = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const token = String(new FormData(e.currentTarget).get("token") ?? "");
    setBusy(true);
    setError("");
    try {
      onChoose((await kvChoose({ url, token })).id);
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
