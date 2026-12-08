/** Editor, split or preview for a Markdown file, remembered per file on this computer. */
import { useState } from "react";

export type Mode = "edit" | "split" | "preview";

const key = (path: string) => `brisa.markdown:${path}`;

export function useMode(path: string) {
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem(key(path)) as Mode | null) ?? "edit");
  const choose = (next: Mode) => {
    if (next === "edit") localStorage.removeItem(key(path));
    else localStorage.setItem(key(path), next);
    setMode(next);
  };
  return { mode, choose, setMode };
}

const modes: [Mode, string, string][] = [
  ["edit", "Editor Only", "M3 4h10M3 7h7M3 10h10M3 13h6"],
  ["split", "Editor and Preview", "M2 3h12v10H2zM8 3v10M3.8 6h2.4M3.8 9h2.4"],
  ["preview", "Preview Only", "M2 3h12v10H2zM4.5 6h7M4.5 8.5h7M4.5 11h4"],
];

export function ModeBar({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  return (
    <div className="markdown-modes" role="radiogroup" aria-label="Markdown view">
      {modes.map(([value, label, d]) => (
        <button key={value} role="radio" aria-checked={mode === value} aria-label={label} title={label} onClick={() => onChange(value)}>
          <svg viewBox="0 0 16 16" aria-hidden>
            <path d={d} />
          </svg>
        </button>
      ))}
    </div>
  );
}
