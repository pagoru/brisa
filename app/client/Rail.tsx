/** The rail at the right: one button for each card that can be opened from it. */
import type { DockviewApi } from "dockview-react";
import { useEffect, useRef, useState, type ButtonHTMLAttributes } from "react";
import { ContextMenu, type MenuAt } from "./git/popups";
import { addDivider, addSpace, DIVIDER, moveEntry, railOrder, railText, removeEntry, SPACE } from "./railOrder";
import { setShared, useSettings } from "./settings/store";
import { K } from "./keys";
import { byComponent } from "./project";
import { RailTasks } from "./RailTasks";

import { chatEntry, railEntries as entries, type RailEntry, railId, railNames as names } from "./railEntries";

type ButtonProps = { entry: RailEntry; dock?: DockviewApi; line?: string; marks: ButtonHTMLAttributes<HTMLButtonElement> & Record<`data-${string}`, unknown>; /** Such as right after a drag. */ blocked?: () => boolean };

function RailButton({ entry, dock, line = "", marks, blocked }: ButtonProps) {
  const shown = !!dock && byComponent(dock, entry.component).some((p) => p.api.isActive);
  return (
    <button
      className={(shown ? "open" : "") + line}
      data-tip={entry.hint ? K(`${entry.label} (${entry.hint})`) : entry.label}
      aria-label={entry.label}
      aria-pressed={shown}
      aria-disabled={!dock}
      onClick={() => dock && !blocked?.() && entry.open(dock)}
      {...marks}
    >
      {entry.icon}
    </button>
  );
}

export function Rail({ dock }: { dock?: DockviewApi }) {
  const [, update] = useState(0);
  const [menu, setMenu] = useState<MenuAt>();
  const [dragging, setDragging] = useState<number>();
  const [over, setOver] = useState<number>();
  const { values } = useSettings();
  const order = railOrder(values["rail.order"], names);
  const save = (next: string[]) => setShared("rail.order", railText(next));

  useEffect(() => {
    if (!dock) return;
    const bump = () => update((n) => n + 1);
    const events = [dock.onDidAddPanel(bump), dock.onDidRemovePanel(bump), dock.onDidActivePanelChange(bump), dock.onDidLayoutFromJSON(bump)];
    bump();
    return () => events.forEach((e) => e.dispose());
  }, [dock]);

  const nav = useRef<HTMLElement>(null);
  const moved = useRef(false);

  /** The slot (0..length) nearest to a pointer height, from the rows' own boxes. */
  const slotAt = (y: number) => {
    const rows = Array.from(nav.current?.querySelectorAll<HTMLElement>("[data-at]") ?? []);
    for (const row of rows) {
      const box = row.getBoundingClientRect();
      if (y < box.top + box.height / 2) return Number(row.dataset.at);
    }
    return order.length;
  };

  /** Pointer events instead of HTML5 drag and drop, which the webviews handle poorly. */
  const press = (e: React.PointerEvent, at: number) => {
    if (e.button !== 0) return;
    const startY = e.clientY;
    let started = false;
    let slot = at;
    const move = (m: PointerEvent) => {
      if (!started && Math.abs(m.clientY - startY) < 4) return;
      if (!started) (started = true), (moved.current = true), setDragging(at);
      slot = slotAt(m.clientY);
      setOver(slot);
    };
    const end = (u: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", key);
      if (started && u.type === "pointerup" && slot !== at && slot !== at + 1) save(moveEntry(order, at, slot));
      setDragging(undefined);
      setOver(undefined);
      setTimeout(() => (moved.current = false), 0);
    };
    const key = (k: KeyboardEvent) => k.key === "Escape" && end(new PointerEvent("pointercancel"));
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", key);
  };

  const menuAt = (e: React.MouseEvent, at: number) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: "Add Space Above", run: () => save(addSpace(order, at)) },
        { label: "Add Space Below", run: () => save(addSpace(order, at + 1)) },
        "separator" as const,
        { label: "Add Divider Above", run: () => save(addDivider(order, at)) },
        { label: "Add Divider Below", run: () => save(addDivider(order, at + 1)) },
        ...(order[at] === SPACE || order[at] === DIVIDER ? ["separator" as const, { label: order[at] === SPACE ? "Remove Space" : "Remove Divider", run: () => save(removeEntry(order, at)) }] : []),
        "separator" as const,
        { label: "Reset Order", run: () => save(names) },
      ],
    });
  };

  return (
    <nav ref={nav} className={"rail" + (dragging !== undefined ? " dragging" : "")} aria-label="Cards" data-tauri-drag-region="deep">
      {order.map((name, at) => {
        const marks = {
          "data-tauri-drag-region": "false",
          "data-at": at,
          onPointerDown: (e: React.PointerEvent) => press(e, at),
          onDragStart: (e: React.DragEvent) => e.preventDefault(),
          onContextMenu: (e: React.MouseEvent) => menuAt(e, at),
        };
        const line = over === at && dragging !== undefined ? " before" : over === at + 1 && at === order.length - 1 && dragging !== undefined ? " after" : "";
        if (name === DIVIDER) return <div key={at} className={"rail-divider" + line} {...marks} />;
        if (name === SPACE) return <div key={at} className={"rail-space" + line} {...marks} />;
        const entry = entries.find((e) => railId(e) === name)!;
        // Keeps its place in the order for when it is back.
        if (entry.when && !entry.when(values)) return null;
        return <RailButton key={name} entry={entry} dock={dock} line={line} marks={marks} blocked={() => moved.current} />;
      })}
      <div className="rail-bottom">
        {chatEntry.when!(values) && <RailButton entry={chatEntry} dock={dock} marks={{ "data-tauri-drag-region": "false" }} />}
        <RailTasks dock={dock} />
      </div>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </nav>
  );
}
