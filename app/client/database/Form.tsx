/** Adds or edits a connection. */
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { dbSave, dbTest, type Connection, type Secrets, type Ssh } from "./api";
import { useAttempt } from "./Connect";
import { failure, said } from "./format";
import { KeepHint, KeepSelect, useNoKeychain } from "./Keep";
import { freshKrv, KrvForm } from "./krv/KrvForm";
import { note as tell } from "./store";

const fresh = (): Connection => ({
  id: crypto.randomUUID(),
  name: "",
  kind: "mysql",
  host: "localhost",
  port: 3306,
  user: "root",
  database: "",
  tls: "on",
  ca: "",
  ssh: null,
  keep: "keychain",
});

export function Form({ root, old, onDone }: { root: string; old?: Connection; onDone: (saved?: Connection) => void }) {
  const [c, setC] = useState<Connection>(old ?? fresh);
  /** Absent while not touched, so an old password stays. */
  const [secrets, setSecrets] = useState<Secrets>({});
  const [note, setNote] = useState("");
  const test = useAttempt(({ trusted }) => dbTest(root, c, secrets, trusted));
  const noKeychain = useNoKeychain();
  useEffect(() => {
    if (noKeychain && !old) setC((c) => (c.keep === "keychain" ? { ...c, keep: "none" } : c));
  }, [noKeychain]);

  const change = (part: Partial<Connection>) => {
    setC({ ...c, ...part });
    setNote("");
  };
  const ssh = (part: Partial<Ssh>) => c.ssh && change({ ssh: { ...c.ssh, ...part } });
  const port = (text: string) => Math.min(65535, Number(text.replace(/\D/g, "")) || 0);
  const pick = async (then: (path: string) => void) => {
    const path = await open({ multiple: false });
    if (path) then(path);
  };
  const save = async () => {
    const saved = { ...c, name: c.name.trim() || (c.krv && (c.krv.where === "file" ? c.krv.path : c.krv.where === "url" ? "Remote KRV" : "Default KRV")) || `${c.database || c.user}@${c.ssh?.host || c.host}` };
    try {
      const unsaved = await dbSave(root, saved, secrets);
      tell(saved.id, unsaved ? `The connection was saved, but not its password. ${said(unsaved)}` : "");
      onDone(saved);
    } catch (e) {
      setNote(said(failure(e)));
    }
  };

  const unchanged = old && old.keep !== "none" ? "Unchanged" : "Asked when it connects";
  return (
    <form className="db-form" onSubmit={(e) => (e.preventDefault(), void save())}>
      <label>Name <input autoFocus value={c.name} placeholder="Optional" onChange={(e) => change({ name: e.target.value })} /></label>
      <label>
        Type
        <select disabled={!!old} value={c.kind} onChange={(e) => change({ kind: e.target.value as Connection["kind"], krv: e.target.value === "krv" ? freshKrv() : undefined })}>
          <option value="mysql">MySQL</option>
          <option value="krv">Deno KRV</option>
        </select>
      </label>
      {c.kind === "krv" ? <KrvForm c={c} change={change} /> : (<>
      <label>Host <input required value={c.host} onChange={(e) => change({ host: e.target.value.trim() })} /></label>
      <label>Port <input required inputMode="numeric" value={c.port || ""} onChange={(e) => change({ port: port(e.target.value) })} /></label>
      <label>User <input value={c.user} onChange={(e) => change({ user: e.target.value })} /></label>
      <label>Password <input type="password" autoComplete="off" value={secrets.password ?? ""} placeholder={unchanged} onChange={(e) => setSecrets({ ...secrets, password: e.target.value })} /></label>
      <label>Save it <KeepSelect value={c.keep} noKeychain={noKeychain} onChange={(keep) => change({ keep })} /></label>
      <KeepHint value={c.keep} noKeychain={noKeychain} />
      <label>Database <input value={c.database} placeholder="Optional" onChange={(e) => change({ database: e.target.value })} /></label>
      <label>
        Encryption
        <select value={c.tls} onChange={(e) => change({ tls: e.target.value as Connection["tls"] })}>
          <option value="on">TLS, any certificate</option>
          <option value="verify">TLS, check the certificate</option>
          <option value="off">None</option>
        </select>
      </label>
      {c.tls === "verify" && (
        <label>
          Authority
          <span className="db-file">
            <input value={c.ca} placeholder="Optional certificate file (.pem)" onChange={(e) => change({ ca: e.target.value })} />
            <button type="button" onClick={() => void pick((ca) => change({ ca }))}>Browse…</button>
          </span>
        </label>
      )}
      <label className="db-check">
        <input type="checkbox" checked={!!c.ssh} onChange={(e) => change({ ssh: e.target.checked ? { host: "", port: null, user: "", key: "" } : null })} />
        Through an SSH tunnel
      </label>
      {c.ssh && (
        <>
          <p className="hint">The host and port above are then as seen from the SSH host.</p>
          <label>SSH host <input required value={c.ssh.host} placeholder="Host, or a name of ~/.ssh/config" onChange={(e) => ssh({ host: e.target.value.trim() })} /></label>
          <label>SSH port <input inputMode="numeric" value={c.ssh.port ?? ""} placeholder="As in ~/.ssh/config, or 22" onChange={(e) => ssh({ port: port(e.target.value) || null })} /></label>
          <label>SSH user <input value={c.ssh.user} placeholder="As in ~/.ssh/config, or yours" onChange={(e) => ssh({ user: e.target.value.trim() })} /></label>
          <label>
            Key file
            <span className="db-file">
              <input value={c.ssh.key} placeholder="The agent and your usual keys" onChange={(e) => ssh({ key: e.target.value })} />
              <button type="button" onClick={() => void pick((key) => ssh({ key }))}>Browse…</button>
            </span>
          </label>
          <label>Passphrase <input type="password" autoComplete="off" value={secrets.ssh ?? ""} placeholder={old && old.keep !== "none" ? "Unchanged" : "Of the key, or the SSH password"} onChange={(e) => setSecrets({ ...secrets, ssh: e.target.value })} /></label>
        </>
      )}
      </>)}
      {test.trouble}
      {note && <div className={note === "It works." ? "db-good" : "db-error"}>{note}</div>}
      <div className="db-buttons">
        <button className="main">Save</button>
        <button type="button" disabled={test.busy} onClick={() => (setNote(""), void test.start().then((ok) => ok && setNote("It works.")))}>
          {test.busy ? "Connecting…" : "Test"}
        </button>
        <button type="button" onClick={() => onDone()}>Cancel</button>
      </div>
    </form>
  );
}
