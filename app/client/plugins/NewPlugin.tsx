/** The dialog of New Plugin. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { message } from "../dialog";
import { LANGUAGES, STARTS, type Start, type Written } from "./fresh";
import { createPlugin } from "./work";

const Choices = <T extends string>({ of, value, onPick, className }: { of: Record<T, string>; value: T; onPick: (it: T) => void; className: string }) => (
  <div className={className} role="radiogroup">
    {(Object.entries(of) as [T, string][]).map(([id, label]) => <button type="button" role="radio" key={id} aria-checked={value === id} onClick={() => onPick(id)}>{label}</button>)}
  </div>
);

export function NewPlugin({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("My Plugin");
  const [written, setWritten] = useState<Written>("ts");
  const [start, setStart] = useState<Start>("panel");
  const field = useRef<HTMLInputElement>(null);
  // Settings takes the focus when it opens, which may be right now.
  useEffect(() => {
    const timer = setTimeout(() => field.current?.focus());
    return () => clearTimeout(timer);
  }, []);
  const ready = !!name.trim() && name.trim().length <= 30;
  const create = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    onClose();
    createPlugin(name.trim(), written, start).catch((error) => message(String(error), { title: "New Plugin", kind: "error" }));
  };
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog new-plugin" role="dialog" aria-label="New Plugin" onSubmit={create} onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}>
        <strong>New Plugin</strong>
        <label>Name<input ref={field} value={name} maxLength={30} spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} /></label>
        <div>Written in<Choices className="kit-segmented" of={LANGUAGES} value={written} onPick={setWritten} /></div>
        {written === "ts" && <div>Start with<Choices className="new-plugin-starts" of={STARTS} value={start} onPick={setStart} /></div>}
        <span className="hint">{written === "ts" ? "It needs nothing else, and runs while you type." : "It needs Rust on this computer. Brisa builds it with cargo each time you save."}</span>
        <div className="buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!ready}>Create</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
