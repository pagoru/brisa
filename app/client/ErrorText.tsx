/** An error in one line, with the rest of it in a dialog. */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { firstLine, plainText } from "./errorMessage";
import "./git/git.css";
import "./errorText.css";

export function ErrorText({ title, text }: { title: string; text: string }) {
  const [open, setOpen] = useState(false);
  const line = firstLine(text);
  return (
    <p className="error error-line">
      <span>{line}</span>
      {(plainText(text) !== line || line.length > 100) && <button className="action" onClick={() => setOpen(true)}>Show more</button>}
      {open && <FullError title={title} text={plainText(text)} onClose={() => setOpen(false)} />}
    </p>
  );
}

function FullError({ title, text, onClose }: { title: string; text: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    // Ahead of the dialog below, which Esc would close too.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  return createPortal(
    // React passes events through the portal: none of these are for what is below.
    <div className="scrim error-scrim" onMouseDown={(e) => (e.stopPropagation(), e.target === e.currentTarget && onClose())}>
      <div className="dialog error-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <strong>{title}</strong>
        <pre>{text}</pre>
        <div className="buttons">
          <button onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
          <button className="primary" autoFocus onClick={onClose}>Close</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
