/** A title bar button with a popup list, optionally filtered by typing. */
import { ProjectBadge } from "./ProjectBadge";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/** A small button at the end of an entry. It leaves the menu open. */
type Action = { title: string; label: ReactNode; run: () => void };

export type Item =
  | {
    label: string;
    hint?: string;
    /** Tooltip of the entry. */
    title?: string;
    icon?: ReactNode;
    /** Drawn in the accent color (shared projects). */
    accent?: boolean;
    /** The project's hash colors (glow.tsx projectTint) and its name: draws its badge and tinted card. */
    project?: { name: string; tint: CSSProperties };
    actions?: Action[];
    /** Run instead of `run` on a Cmd (macOS) or Ctrl click. */
    runModified?: () => void;
    run: () => void;
  }
  | { heading: string }
  | "separator";

type Props = {
  title: string;
  children: ReactNode;
  open: boolean;
  onToggle: (open: boolean) => void;
  items: Item[];
  /** Shows a text field. */
  search?: string;
  /** Drawn between the text field and the entries. */
  extra?: ReactNode;
  align?: "right";
  disabled?: boolean;
};

export function Dropdown({ title, children, open, onToggle, align, ...menu }: Props) {
  return (
    <div className="dropdown">
      <button
        className={open ? "open" : ""}
        title={title}
        disabled={menu.disabled}
        // Keeps the click from reaching the open menu's "clicked outside" handler.
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => onToggle(!open)}
      >
        {children}
      </button>
      {open && <Menu {...menu} align={align} onClose={() => onToggle(false)} />}
    </div>
  );
}

type MenuProps = Pick<Props, "items" | "search" | "extra" | "align"> & { onClose: () => void };

function Menu({ items, search, extra, align, onClose }: MenuProps) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const menu = useRef<HTMLDivElement>(null);

  const matches = (item: Item) =>
    typeof item === "object" && "run" in item && item.label.toLowerCase().includes(query.toLowerCase());
  const shown = query ? items.filter(matches) : items;
  const choices = shown.filter((item) => typeof item === "object" && "run" in item);
  const active = choices[Math.min(index, choices.length - 1)];

  const choose = (item: Item) => {
    if (typeof item !== "object" || !("run" in item)) return;
    onClose();
    item.run();
  };

  useEffect(() => {
    // Focus goes back where it was (usually the editor) if the menu closes without a choice.
    const before = document.activeElement as HTMLElement | null;
    (menu.current!.querySelector("input") ?? menu.current!).focus();
    const outside = (e: MouseEvent) => !menu.current!.contains(e.target as Node) && onClose();
    window.addEventListener("mousedown", outside, true);
    return () => {
      window.removeEventListener("mousedown", outside, true);
      if (!document.activeElement || document.activeElement === document.body) before?.focus();
    };
  }, []);

  useEffect(() => {
    menu.current!.querySelector(".item.active")?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step) setIndex((Math.min(index, choices.length - 1) + step + choices.length) % (choices.length || 1));
    else if (e.key === "Enter" && active) choose(active);
    else if (e.key === "Escape") onClose();
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={menu}
      tabIndex={-1}
      className={["menu", align].filter(Boolean).join(" ")}
      data-tauri-drag-region="false"
      onKeyDown={onKeyDown}
    >
      {search && (
        <input
          placeholder={search}
          value={query}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
        />
      )}
      {extra}
      <div className="items">
        {shown.map((item, i) => {
          if (item === "separator") return <div key={i} className="separator" />;
          if ("heading" in item) return <div key={i} className="heading">{item.heading}</div>;
          return (
            <div
              key={i}
              className={["item", item === active && "active", item.accent && "accent", item.project && "project-card"].filter(Boolean).join(" ")}
              style={item.project?.tint}
              title={item.title}
              onMouseMove={() => setIndex(choices.indexOf(item))}
              onClick={(e) => (e.metaKey || e.ctrlKey) && item.runModified ? (onClose(), item.runModified()) : choose(item)}
            >
              {item.project && <ProjectBadge name={item.project.name} />}
              {item.icon}
              <span>{item.label}</span>
              {item.hint && <span className="hint">{item.hint}</span>}
              {item.actions?.map((action) => (
                <button
                  key={action.title}
                  className="action"
                  title={action.title}
                  onClick={(e) => {
                    e.stopPropagation();
                    action.run();
                  }}
                >
                  {action.label}
                </button>
              ))}
            </div>
          );
        })}
        {choices.length === 0 && <div className="empty">No matches</div>}
      </div>
    </div>
  );
}
