/** Asks before an entry goes, with what else belongs to it: Deno KV does not know. */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { fail } from "../krv/use";
import { shortKey } from "../../../core/kv/value";
import { kvDelete, kvRelated, type KvRelated } from "./api";

type Props = { id: string; keys: string[]; onClose: () => void; onDone: () => void };

export function DeleteDialog({ id, keys, onClose, onDone }: Props) {
  const [related, setRelated] = useState<KvRelated[]>();
  const [cut, setCut] = useState(false);
  const [also, setAlso] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => void kvRelated(id, keys[0]).then(({ found: all, cut }) => { setRelated(all); setCut(cut); setAlso(new Set(all.filter((r) => r.index).map((r) => r.key))); }, () => setRelated([])), []);
  const toggle = (key: string) => setAlso((now) => { const next = new Set(now); if (!next.delete(key)) next.add(key); return next; });
  const count = keys.length + also.size;
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog krv-dialog" onKeyDown={(e) => e.key === "Escape" && onClose()} onSubmit={(e) => { e.preventDefault(); void kvDelete(id, [...keys, ...also]).then(() => (onClose(), onDone()), (e) => (onClose(), fail(e))); }}>
        <strong>Delete this entry?</strong>
        <code className="kv-key">{keys[0]}</code>
        {!!related?.length && (
          <>
            <span>These have its id too:</span>
            <div className="kv-also">
              {related.map((r) => (
                <label key={r.key}><input type="checkbox" checked={also.has(r.key)} onChange={() => toggle(r.key)} /> <code title={r.key}>{shortKey(r.key)}</code> <span className="hint">{r.index ? "finds it" : r.where}</span></label>
              ))}
            </div>
            {related.length > 1 && <button type="button" className="krv-link" onClick={() => setAlso(new Set(also.size === related.length ? [] : related.map((r) => r.key)))}>{also.size === related.length ? "None of them" : "All of them"}</button>}
          </>
        )}
        {cut && <span className="hint">This database is big, so there may be others.</span>}
        <div className="buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" autoFocus disabled={!related}>{count === 1 ? "Delete" : `Delete ${count} Entries`}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
