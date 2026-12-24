/** Names that the bucket has already, before an upload. */
import { useState } from "react";
import { createPortal } from "react-dom";
import type { Sent } from "./api";
import { many } from "./format";

const WAYS = { replace: "Replace them", keep: "Keep both, with a number", skip: "Skip them" };

export function Conflicts({ files, bucket, versions, onClose, onDone }: { files: Sent[]; bucket: string; versions: boolean; onClose: () => void; onDone: (files: Sent[]) => void }) {
  const [way, setWay] = useState<keyof typeof WAYS>("replace");
  const taken = files.filter((f) => f.exists);
  const names = new Set(files.map((f) => f.key));
  const both = (key: string) => {
    const dot = key.lastIndexOf("."), at = dot > key.lastIndexOf("/") + 1 ? dot : key.length;
    let n = 2, name = key;
    while (names.has(name)) name = `${key.slice(0, at)}-${n++}${key.slice(at)}`;
    names.add(name);
    return name;
  };
  const start = () => onDone(way === "skip" ? files.filter((f) => !f.exists) : way === "keep" ? files.map((f) => (f.exists ? { ...f, key: both(f.key) } : f)) : files);
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog krv-dialog" onKeyDown={(e) => e.key === "Escape" && onClose()} onSubmit={(e) => (e.preventDefault(), start())}>
        <strong>{taken.length === 1 ? "1 name is" : `${taken.length} names are`} taken in {bucket}</strong>
        <ul className="s3-taken">{taken.slice(0, 6).map((f) => <li key={f.key}>{f.key}</li>)}{taken.length > 6 && <li className="hint">and {taken.length - 6} more</li>}</ul>
        {Object.entries(WAYS).map(([k, label]) => <label key={k} className="krv-way"><input type="radio" name="way" autoFocus={k === "replace"} checked={way === k} onChange={() => setWay(k as keyof typeof WAYS)} /><span>{taken.length === 1 ? label.replace("them", "it") : label}{k === "replace" && <span className="hint">{versions ? "If the bucket keeps old versions, the old file can be brought back." : "What was there is lost: this storage keeps no versions."}</span>}</span></label>)}
        <div className="buttons"><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={way === "skip" && taken.length === files.length}>Upload {way === "skip" ? many(files.length - taken.length, "File") : many(files.length, "File")}</button></div>
      </form>
    </div>,
    document.body,
  );
}
