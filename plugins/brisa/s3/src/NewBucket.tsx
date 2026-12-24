import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { failure, said } from "@brisa/parts/database/format";
import { createBucket, type Connection } from "./api";
import { KINDS } from "./kinds";

/** The rules of S3, which other services follow. */
export function wrong(name: string) {
  if (name.length < 3 || name.length > 63) return "3 to 63 letters.";
  if (/[^a-z0-9.-]/.test(name)) return "Only a to z, 0 to 9, dashes and dots.";
  if (!/^[a-z0-9].*[a-z0-9]$/.test(name) || /\.\./.test(name) || /^\d+\.\d+\.\d+\.\d+$/.test(name)) return "It starts and ends with a letter or a number, and is not an address.";
  return "";
}

export function NewBucket({ c, onClose, onDone }: { c: Connection; onClose: () => void; onDone: (bucket: string) => void }) {
  const [name, setName] = useState(""), [region, setRegion] = useState(c.region), [versions, setVersions] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const why = wrong(name), kind = KINDS[c.kind];
  const start = (e: FormEvent) => {
    e.preventDefault();
    if (why) return setError(why);
    setBusy(true);
    createBucket(c.id, name, region, versions).then(() => onDone(name), (e) => (setError(said(failure(e))), setBusy(false)));
  };
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog krv-dialog" onKeyDown={(e) => e.key === "Escape" && onClose()} onSubmit={start}>
        <strong>New bucket in {c.name}</strong>
        <label>Name <input autoFocus value={name} spellCheck={false} autoCapitalize="off" placeholder="my-shop-uploads" onChange={(e) => (setName(e.target.value.toLowerCase().replace(/[\s_]/g, "-")), setError(""))} /></label>
        {c.kind === "aws" && <label>Region <select value={region} onChange={(e) => setRegion(e.target.value)}>{kind.regions.map((r) => <option key={r}>{r}</option>)}</select></label>}
        {kind.versions && <label className="krv-way"><input type="checkbox" checked={versions} onChange={(e) => setVersions(e.target.checked)} /><span>Keep old versions of files<span className="hint">What is replaced or deleted can be brought back. Old versions take room too.</span></span></label>}
        <span className="hint">It starts private. {c.kind === "aws" ? "Its name has to be free in all of Amazon S3." : ""}</span>
        {error && <div className="db-error krv-error">{error}</div>}
        <div className="buttons"><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !name}>{busy ? "Creating…" : "Create"}</button></div>
      </form>
    </div>,
    document.body,
  );
}
