/** A title bar button with a popup list, optionally filtered by typing. */
import { chevron } from "./icons";
import { ProjectBadge } from "./ProjectBadge";
import { isEntry, isSubmenu, search as find } from "./dropdownItems";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/** A small button at the end of an entry. It leaves the menu open. */
type Action = { title: string; label: ReactNode; run: () => void };

export type Choice = {
    label: string;
    hint?: string;
    /** Drawn dim; `title` says why. */
    disabled?: boolean;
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
  };
/** Opens a list beside it. */
export type Submenu = { label: string; icon?: ReactNode; items: Choice[] };
export type Item = Choice | Submenu | { heading: string } | "separator";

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

  /** The open submenu: its entry in the keys' hands, or -1 while only the pointer is over its parent. */
  const [sub, setSub] = useState<number>();
  const [subTop, setSubTop] = useState(0);
  const [subLeft, setSubLeft] = useState<number>();

  const shown = find(items, query);
  const choices = shown.filter(isEntry);
  const active = choices[Math.min(index, choices.length - 1)];
  const beside = active && isSubmenu(active) && sub !== undefined ? active : undefined;

  const go = (to: number) => {
    if (to === index) return;
    setIndex(to);
    setSub(undefined);
  };
  const choose = (item: Choice | Submenu) => {
    if (isSubmenu(item)) return setSub(0);
    if (item.disabled) return;
    onClose();
    item.run();
  };

  useLayoutEffect(() => {
    // Beside its row, which may have scrolled.
    const row = beside && menu.current!.querySelector(".item.active");
    if (!row) return;
    const box = menu.current!.getBoundingClientRect();
    setSubTop(row.getBoundingClientRect().top - box.top - 5);
    // To the side with room; over the menu when there is none.
    const wide = menu.current!.querySelector<HTMLElement>(".menu.sub")!.offsetWidth;
    setSubLeft(box.right + wide <= window.innerWidth ? undefined : Math.max(box.left - wide, 4) - box.left);
  }, [beside]);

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
    const inside = beside && sub! >= 0 && beside.items.length ? beside.items : undefined;
    const at = inside && Math.min(sub!, inside.length - 1);
    if (inside && step) setSub((at! + step + inside.length) % inside.length);
    else if (inside && e.key === "Enter") choose(inside[at!]);
    else if (inside && (e.key === "ArrowLeft" || e.key === "Escape")) setSub(undefined);
    else if (!inside && e.key === "ArrowRight" && active && isSubmenu(active)) setSub(0);
    else if (step) go((Math.min(index, choices.length - 1) + step + choices.length) % (choices.length || 1));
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
            go(0);
          }}
        />
      )}
      {extra}
      <div className="items">
        {shown.map((item, i) => {
          if (item === "separator") return <div key={i} className="separator" />;
          if ("heading" in item) return <div key={i} className="heading">{item.heading}</div>;
          if (isSubmenu(item)) {
            return (
              <div
                key={i}
                className={item === active ? "item active" : "item"}
                aria-haspopup="menu"
                onMouseMove={() => {
                  go(choices.indexOf(item));
                  setSub((now) => (item === active && now !== undefined ? now : -1));
                }}
                onClick={() => {
                  // Touch moves no pointer over it first.
                  go(choices.indexOf(item));
                  choose(item);
                }}
              >
                {item.icon}
                <span>{item.label}</span>
                <span className="hint">{chevron(false)}</span>
              </div>
            );
          }
          return (
            <div
              key={i}
              aria-disabled={item.disabled}
              className={["item", item === active && "active", item.accent && "accent", item.project && "project-card"].filter(Boolean).join(" ")}
              style={item.project?.tint}
              title={item.title}
              onMouseMove={() => !item.disabled && go(choices.indexOf(item))}
              onClick={(e) => !item.disabled && (e.metaKey || e.ctrlKey) && item.runModified ? (onClose(), item.runModified()) : choose(item)}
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
                  disabled={item.disabled}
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
      {beside && (
        <div className="menu sub" style={{ top: subTop, left: subLeft }}>
          {beside.items.map((item, i) => (
            <div key={item.label} className={i === sub ? "item active" : "item"} title={item.title} onMouseMove={() => setSub(i)} onClick={() => choose(item)}>
              {item.icon}
              <span>{item.label}</span>
              {item.hint && <span className="hint">{item.hint}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
