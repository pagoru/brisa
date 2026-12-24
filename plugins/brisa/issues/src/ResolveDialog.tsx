/** How an issue ended, asked when it is closed. */
import { useState } from "react";
import { createPortal } from "react-dom";

const HELP: Record<string, string> = { done: "PR #123", wontfix: "Why not", duplicate: "duplicate of 0012" };

type Props = { title: string; status: string; initial: string; onClose: () => void; onDone: (resolution: string) => void };

export function ResolveDialog({ title, status, initial, onClose, onDone }: Props) {
  const [value, setValue] = useState(initial);
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="dialog"
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        onSubmit={(e) => {
          e.preventDefault();
          onClose();
          onDone(value.trim());
        }}
      >
        <strong>{title}</strong>
        <input autoFocus value={value} placeholder={HELP[status]} aria-label="Resolution" spellCheck={false} onChange={(e) => setValue(e.target.value)} />
        <span className="hint">Its file moves to closed/.</span>
        <div className="buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!value.trim()}>Close Issue</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
