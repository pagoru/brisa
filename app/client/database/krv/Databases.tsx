/** Which database the diagram shows: a file, a new one or a remote one. The choice is kept on this computer, not in the project. */
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { NameDialog } from "../../git/popups";
import { icons } from "../../icons";
import type { Keep } from "../api";
import { failure, said } from "../format";
import { KeepSelect, useNoKeychain } from "../Keep";
import { krvChoose, krvDatabases, type KrvChoice, type KrvDatabase } from "./api";
import { fail } from "./KrvTree";

/** Asks for a file, and opens it. */
export async function openFileOf(id: string, onChoose: (id: string) => void) {
  const path = await open({ multiple: false, title: "Open a Deno KV database", filters: [{ name: "Deno KV", extensions: ["db", "sqlite", "sqlite3"] }] });
  if (path) await krvChoose(id, { path: String(path) }).then((c) => onChoose(c.id), fail);
}

type Props = { id: string; at: DOMRect; onChoose: (id: string) => void; onClose: () => void };

export function Databases({ id, at, onChoose, onClose }: Props) {
  const place = useRef<HTMLDivElement>(null);
  const [list, setList] = useState<KrvDatabase[]>();
  const [ask, setAsk] = useState<"new" | "remote">();
  useEffect(() => void krvDatabases(id).then(setList, fail), []);
  useEffect(() => {
    if (ask) return;
    const outside = (e: Event) => !place.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("mousedown", outside, true);
    addEventListener("keydown", key);
    return () => {
      removeEventListener("mousedown", outside, true);
      removeEventListener("keydown", key);
    };
  }, [ask]);
  const choose = (to: string) => {
    onClose();
    if (to !== id) onChoose(to);
  };
  if (ask === "new") {
    return (
      <NameDialog
        question={{ title: "New database", initial: "krv/new.db", placeholder: "krv/new.db", spaces: true, ok: "Create", run: (create) => void krvChoose(id, { create }).then((c) => onChoose(c.id), fail) }}
        onClose={onClose}
      />
    );
  }
  if (ask === "remote") return <Remote id={id} onChoose={choose} onClose={onClose} />;
  return createPortal(
    <div ref={place} className="menu context kd-dbs" style={{ top: at.bottom + 4, right: innerWidth - at.right }}>
      {!list && <div className="db-note">Looking for databases…</div>}
      {list?.map((d) => (
        <button key={d.id} className="item" aria-current={d.id === id} onClick={() => choose(d.id)}>
          <span className="kd-tick">{d.id === id ? "✓" : ""}</span>
          <span>{d.name}</span>
          <span className="hint">{d.detail}</span>
        </button>
      ))}
      {!!list?.length && <div className="separator" />}
      <button className="item" onClick={() => (onClose(), void openFileOf(id, onChoose))}><span className="kd-tick">{icons.folder}</span>Open File…</button>
      <button className="item" onClick={() => setAsk("new")}><span className="kd-tick">{icons.database}</span>New Database…</button>
      <button className="item" onClick={() => setAsk("remote")}><span className="kd-tick">{icons.monitor}</span>Remote Database…</button>
    </div>,
    document.body,
  );
}

function Remote({ id, onChoose, onClose }: Omit<Props, "at">) {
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
