/** The lines of an options page, in the Database and S3 panels. */
import { useEffect, useState, type ReactNode } from "react";

export const Part = ({ title, scope, children }: { title: string; scope?: string; children: ReactNode }) => (
  <section>
    <h4>{title}{scope && <span className="hint">{scope}</span>}</h4>
    {children}
  </section>
);

export const Line = ({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) => (
  <div className="ko-line">
    <span>{label}</span>
    <div>
      <div className="ko-value">{children}</div>
      {hint && <span className="hint">{hint}</span>}
    </div>
  </div>
);

/** Saved with Enter, or when it is left. */
export function Text({ label, value, placeholder, onDone }: { label: string; value: string; placeholder?: string; onDone: (text: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const done = () => { if (text.trim() !== value) onDone(text.trim()), setText(value); };
  return <input aria-label={label} value={text} placeholder={placeholder} spellCheck={false} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), done())} />;
}
