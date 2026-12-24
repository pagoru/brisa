/** Pieces that the card and its dialogs share. */
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { classHighlighter, highlightCode } from "@lezer/highlight";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { icons } from "@brisa/parts/icons";
import { useProject } from "@brisa/parts/project";
import type { Member, Quote } from "@brisa/parts/chat/api";
import { DAYS, inside, lasts } from "./format";

const glyph = (d: string) => (
  <svg className="icon" viewBox="0 0 16 16" aria-hidden><path fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" d={d} /></svg>
);
export const lock = glyph("M4 7.3h8v5.7H4zM5.7 7.3V5.2a2.3 2.3 0 0 1 4.6 0v2.1");
export const clock = glyph("M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM8 5v3.2l2 1.4");
export const people = glyph("M6 3.2a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4ZM2 13c0-2.2 1.7-3.7 4-3.7s4 1.5 4 3.7M10.6 3.5a2.1 2.1 0 0 1 0 3.9M11.8 9.6c1.4.5 2.2 1.7 2.2 3.4");
export const dots = glyph("M3.5 8h.01M8 8h.01M12.5 8h.01");

export const Face = ({ name, tone, picture }: { name: string; tone: number; picture: string }) =>
  // Only a small picture that came sealed with the profile: nothing is loaded from the web.
  picture.startsWith("data:image/jpeg;base64,") ? <img className="project-badge" src={picture} alt="" /> : (
    <span className="project-badge" style={Object.fromEntries([1, 2, 3, 4].map((n) => [`--tone-${n}`, `0.14 ${(tone % 360) + (n - 1) * 12}`])) as CSSProperties}>
      {(Array.from(name.trim())[0] ?? "?").toUpperCase()}
    </span>
  );

/** A face with a green dot while the person has Brisa open. */
export const Person = ({ member }: { member: Member }) => (
  <span className="chat-person"><Face {...member} />{member.online && <span className="chat-online" />}</span>
);

export const Tag = ({ login }: { login?: string }) => (login ? <span className="hint">@{login}</span> : null);

function Code({ path, text: raw }: { path: string; text: string }) {
  // Without the indentation all its lines share.
  const indent = Math.min(...raw.split("\n").filter((l) => l.trim()).map((l) => l.search(/\S/)));
  const text = Number.isFinite(indent) ? raw.split("\n").map((l) => l.slice(indent)).join("\n") : raw;
  const [parts, setParts] = useState<ReactNode[]>();
  useEffect(() => {
    let on = true;
    const file = path.split("/").at(-1)!;
    LanguageDescription.matchFilename(languages, file)?.load().then(({ language }) => {
      const out: ReactNode[] = [];
      highlightCode(text, language.parser.parse(text), classHighlighter, (piece, classes) => out.push(classes ? <span key={out.length} className={classes}>{piece}</span> : piece), () => out.push("\n"));
      if (on) setParts(out);
    }, () => {});
    return () => void (on = false);
  }, [path, text]);
  return <pre className="markdown-body"><code>{parts ?? text}</code></pre>;
}

export function QuoteBox({ quote, onClose }: { quote: Quote; onClose?: () => void }) {
  const { root, openFile } = useProject();
  const lines = quote.from === quote.to ? quote.from : `${quote.from}-${quote.to}`;
  const file = inside(root, quote);
  return (
    <div className="chat-quote">
      <div className="chat-quote-head">
        <button title="Open in the editor" disabled={!file} onClick={() => file && openFile(file, { line: quote.from, column: 1 })}>{quote.path}:{lines}</button>
        {onClose && <button className="card-action" aria-label="Remove the code" onClick={onClose}>{icons.close}</button>}
      </div>
      <Code path={quote.path} text={quote.code} />
    </div>
  );
}

export function Box({ title, wide, children, onClose, onSubmit }: { title: string; wide?: boolean; children: ReactNode; onClose: () => void; onSubmit?: () => void }) {
  return createPortal(
    // React passes events through the portal: none of these are for the card.
    <div className="scrim" onMouseDown={(e) => (e.stopPropagation(), e.target === e.currentTarget && onClose())}>
      <form className={wide ? "dialog chat-wide" : "dialog"} role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => e.key === "Escape" && onClose()} onSubmit={(e) => { e.preventDefault(); onSubmit?.(); }}>
        <strong>{title}</strong>
        {children}
      </form>
    </div>,
    document.body,
  );
}

/** Runs what a button asks for, once at a time, and keeps what went wrong. */
export function useWork() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const run = async (work: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true);
    setProblem("");
    try {
      await work();
      return true;
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, setProblem, run };
}

export const DaysField = ({ value, onChange }: { value: number; onChange: (days: number) => void }) => (
  <label className="chat-field wide">Messages disappear after
    <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {DAYS.map((d) => <option key={d} value={d}>{lasts(d)}</option>)}
    </select>
  </label>
);
