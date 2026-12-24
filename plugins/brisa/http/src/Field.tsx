import { useRef, useState } from "react";

/** What a `{{name}}` stands for now, or undefined. */
export type Value = (name: string) => string | undefined;

/** A line of text with its `{{variables}}` colored; the ones without a value are marked. */
export function Field({ text, onChange, value, label, hint, disabled }: { text: string; onChange: (text: string) => void; value: Value; label: string; hint?: string; disabled?: boolean }) {
  const [draft, setDraft] = useState<string>();
  const shade = useRef<HTMLDivElement>(null);
  const shown = draft ?? text;
  const parts = shown.split(/(\{\{.*?\}\})/);
  const names = parts.filter((p) => p.startsWith("{{")).map((p) => p.slice(2, -2).trim());
  return (
    <div className="req-field" title={names.map((n) => `{{${n}}}: ${value(n) ?? "no value"}`).join("\n") || undefined}>
      <div className="req-shade" ref={shade} aria-hidden>
        {parts.map((p, i) => p.startsWith("{{") ? <span key={i} className={value(p.slice(2, -2).trim()) === undefined ? "req-var bad" : "req-var"}>{p}</span> : p)}
      </div>
      <input aria-label={label} placeholder={hint} value={shown} disabled={disabled} spellCheck={false} autoCapitalize="off" autoCorrect="off"
        onFocus={() => setDraft(text)} onBlur={() => setDraft(undefined)}
        onScroll={(e) => (shade.current!.scrollLeft = e.currentTarget.scrollLeft)}
        onChange={(e) => (setDraft(e.target.value), onChange(e.target.value))} />
    </div>
  );
}
