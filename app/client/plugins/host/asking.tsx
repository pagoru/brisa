/** The dialogs and messages of plugins. They are over everything, and one that a plugin opened closes when it stops. */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { Dialogs, Tone } from "../api/brisa";
import { Drawn, toneColor } from "./kit";
import { start } from "./menus";
import { owned, type Running } from "./registry";

/** Puts a dialog on the window until it closes. */
export function showDialog<T>(run: Running, render: (close: (result?: T) => void) => ReactNode, { title, width }: { title?: string; width?: number } = {}): Promise<T | undefined> {
  return new Promise((done) => {
    const box = document.body.appendChild(document.createElement("div"));
    const root = createRoot(box);
    const before = document.activeElement as HTMLElement | null;
    let open = true;
    const close = (result?: T) => {
      if (!open) return;
      open = false;
      off();
      window.removeEventListener("keydown", escape, true);
      setTimeout(() => {
        root.unmount();
        box.remove();
      });
      before?.focus();
      done(result);
    };
    const off = owned(run, () => close());
    // Also when nothing in it has the keyboard.
    const escape = (e: KeyboardEvent) => e.key === "Escape" && !box.contains(document.activeElement) && close();
    window.addEventListener("keydown", escape, true);
    root.render(
      <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
        <div role="dialog" aria-label={title} className="dialog plugin-ask" style={width ? { width } : undefined} onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") close();
        }}>
          {title && <strong>{title}</strong>}
          <Drawn owner={run}>{render(close)}</Drawn>
        </div>
      </div>,
    );
  });
}

export function Prompt({ question, close }: { question: Parameters<Dialogs["prompt"]>[0]; close: (value?: string) => void }) {
  const [value, setValue] = useState(question.first ?? "");
  const wrong = value ? question.check?.(value) : undefined;
  const ready = !!value.trim() && !wrong;
  return (
    <form onSubmit={(e) => (e.preventDefault(), ready && close(value))}>
      <input autoFocus value={value} placeholder={question.placeholder} spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => setValue(e.target.value)} />
      {wrong && <span className="wrong">{wrong}</span>}
      <div className="buttons">
        <button type="button" onClick={() => close()}>Cancel</button>
        <button className="primary" disabled={!ready}>{question.ok ?? "OK"}</button>
      </div>
    </form>
  );
}

/** More than this in sight is no list to look through: typing finds the rest. */
const MOST = 200;

export function Pick<T>({ question, close }: { question: { items: T[]; label: (it: T) => string; hint?: (it: T) => string | undefined }; close: (it?: T) => void }) {
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const found = question.items.filter((it) => words.every((word) => question.label(it).toLowerCase().includes(word))).slice(0, MOST);
  const active = Math.min(at, found.length - 1);
  useEffect(() => void list.current?.children[active]?.scrollIntoView({ block: "nearest" }), [active]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step && found.length) setAt((active + step + found.length) % found.length);
    else if (e.key === "Enter" && found[active] !== undefined) close(found[active]);
    else return;
    e.preventDefault();
  };
  return (
    <div onKeyDown={onKeyDown}>
      <input autoFocus value={text} placeholder="Search" spellCheck={false} onChange={(e) => (setText(e.target.value), setAt(0))} />
      <div ref={list} className="picks" role="listbox">
        {found.map((it, i) => (
          <div key={i} role="option" aria-selected={i === active} className="row kit-row" aria-current={i === active || undefined} onClick={() => close(it)}>
            <span className="kit-label">{question.label(it)}</span>
            <span className="hint">{question.hint?.(it)}</span>
          </div>
        ))}
        {!found.length && <div className="row kit-row">Nothing found</div>}
      </div>
    </div>
  );
}

type Toast = { id: number; owner: Running; text: string; tone?: Tone; actions: { label: string; run: () => void }[] };
let toasts: readonly Toast[] = [];
let next = 0;
const listeners = new Set<() => void>();
const set = (all: readonly Toast[]) => {
  toasts = all;
  listeners.forEach((listener) => listener());
};
const drop = (id: number) => set(toasts.filter((it) => it.id !== id));

/** With something to press it waits longer. */
const STAYS = { plain: 5000, actions: 12_000 };

export function toast(owner: Running, text: string, { tone, actions = [] }: Parameters<Dialogs["toast"]>[1] = {}) {
  const id = ++next;
  set([...toasts.filter((it) => it.owner !== owner || it.text !== text), { id, owner, text, tone, actions }]);
  setTimeout(() => drop(id), actions.length ? STAYS.actions : STAYS.plain);
}

export function Toasts() {
  const all = useSyncExternalStore((listener) => (listeners.add(listener), () => void listeners.delete(listener)), () => toasts);
  if (!all.length) return null;
  return (
    <div className="plugin-toasts" role="status">
      {all.map(({ id, owner, text, tone, actions }) => (
        <div key={id}>
          <i style={{ background: toneColor(tone ?? "accent") }} />
          <span>{text}</span>
          {actions.map(({ label, run }) => <button key={label} onClick={() => (drop(id), start(owner, run))}>{label}</button>)}
          <button aria-label="Close" onClick={() => drop(id)}>×</button>
        </div>
      ))}
    </div>
  );
}
