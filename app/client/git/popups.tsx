/** A right-click menu and a one-field dialog, drawn over the whole window. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type MenuItem = { label: string; run: () => void; disabled?: boolean; hint?: string } | "separator" | Later;
/** Items that a plugin still has to say. They show once it did. */
export type Later = { later: Promise<MenuItem[]> };
export const isLater = (it: MenuItem): it is Later => typeof it === "object" && "later" in it;
export type MenuAt = { x: number; y: number; items: MenuItem[] };

export function ContextMenu({ at, onClose }: { at: MenuAt; onClose: () => void }) {
  const menu = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState<ReadonlyMap<unknown, MenuItem[]>>(new Map());
  const items = at.items.flatMap((it) => (isLater(it) ? said.get(it.later) ?? [] : [it]));

  useEffect(() => {
    let shut = false;
    for (const it of at.items) {
      if (isLater(it)) void it.later.then((items) => shut || setSaid((all) => new Map(all).set(it.later, items)), () => {});
    }
    return () => void (shut = true);
  }, [at]);

  useEffect(() => {
    const element = menu.current!;
    // Keep it inside the window.
    element.style.left = `${Math.min(at.x, window.innerWidth - element.offsetWidth - 8)}px`;
    element.style.top = `${Math.min(at.y, window.innerHeight - element.offsetHeight - 8)}px`;
    element.focus();
    const outside = (e: Event) => !element.contains(e.target as Node) && onClose();
    window.addEventListener("mousedown", outside, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("mousedown", outside, true);
      window.removeEventListener("blur", onClose);
    };
  }, [at, items.length]);

  return createPortal(
    <div ref={menu} className="menu context" tabIndex={-1} onKeyDown={(e) => {
      if (e.key === "Escape") return onClose();
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const buttons = [...menu.current!.querySelectorAll<HTMLElement>("button:enabled")];
      const now = buttons.indexOf(document.activeElement as HTMLElement);
      buttons.at(now < 0 ? (step > 0 ? 0 : -1) : (now + step) % buttons.length)?.focus();
    }}>
      {items.map((item, i) =>
        item === "separator" || isLater(item)
          ? <div key={i} className="separator" />
          : (
            <button
              key={i}
              className="item"
              disabled={item.disabled}
              onClick={() => {
                onClose();
                item.run();
              }}
            >
              {item.label}
              {item.hint && <span className="hint">{item.hint}</span>}
            </button>
          )
      )}
    </div>,
    document.body,
  );
}

export type Question = {
  title: string;
  initial?: string;
  placeholder?: string;
  /** Keeps spaces, for what is not a branch. */
  spaces?: boolean;
  /** A checkbox under the field, checked at first. */
  option?: string;
  ok: string;
  run: (value: string, option: boolean) => void;
};

/** Asks for a name, a branch's unless told otherwise. Spaces become dashes, except with `spaces`. */
export function NameDialog({ question, onClose }: { question: Question; onClose: () => void }) {
  const [value, setValue] = useState(question.initial ?? "");
  const [option, setOption] = useState(true);

  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="dialog"
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        onSubmit={(e) => {
          e.preventDefault();
          if (!value.trim()) return;
          onClose();
          question.run(value, option);
        }}
      >
        <strong>{question.title}</strong>
        <input
          autoFocus
          value={value}
          placeholder={question.placeholder ?? "Branch name"}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => setValue(question.spaces ? e.target.value : e.target.value.replace(/\s/g, "-"))}
        />
        {question.option && (
          <label>
            <input type="checkbox" checked={option} onChange={(e) => setOption(e.target.checked)} />
            {question.option}
          </label>
        )}
        <div className="buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!value.trim()}>{question.ok}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
