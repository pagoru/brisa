/** The rail at the right: one button for each card that can be opened from it. */
import type { DockviewApi } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { ContextMenu, type MenuAt } from "./git/popups";
import { addDivider, addSpace, DIVIDER, moveEntry, railOrder, railText, removeEntry, SPACE } from "./railOrder";
import { setShared, useSettings } from "./settings/store";
import { K } from "./keys";
import { byComponent } from "./project";
import { RailTasks } from "./RailTasks";

import { useSync } from "./sync/store";
import { railEntries as entries, railId, railNames as names } from "./railEntries";

export function Rail({ dock }: { dock?: DockviewApi }) {
  const [, update] = useState(0);
  const [menu, setMenu] = useState<MenuAt>();
  const [dragging, setDragging] = useState<number>();
  const [over, setOver] = useState<number>();
  const { values, problems, localProblems, projectProblems, error: settingsError } = useSettings();
  const syncFailed = useSync().status.kind === "attention";
  const mistakes = problems.length + localProblems.length + projectProblems.length + (settingsError ? 1 : 0);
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
    <nav ref={nav} className={"rail" + (dragging !== undefined ? " dragging" : "")} aria-label="Cards">
      {order.map((name, at) => {
        const marks = {
          "data-at": at,
          onPointerDown: (e: React.PointerEvent) => press(e, at),
          onDragStart: (e: React.DragEvent) => e.preventDefault(),
          onContextMenu: (e: React.MouseEvent) => menuAt(e, at),
        };
        const line = over === at && dragging !== undefined ? " before" : over === at + 1 && at === order.length - 1 && dragging !== undefined ? " after" : "";
        if (name === DIVIDER) return <div key={at} className={"rail-divider" + line} {...marks} />;
        if (name === SPACE) return <div key={at} className={"rail-space" + line} {...marks} />;
        const entry = entries.find((e) => railId(e) === name)!;
        // Settings and Brisa Settings share one card: the one it was opened from is lit.
        const shown =
          !!dock &&
          byComponent(dock, entry.component).some(
            (p) => p.api.isActive && (entry.component !== "settings" || ((p.params as { page?: string } | undefined)?.page === "project") === (entry.page === "project")),
          );
        const appProblems = mistakes - projectProblems.length;
        const attention = entry.component === "settings" && (entry.page ? projectProblems.length > 0 : appProblems > 0 || syncFailed);
        const label = !attention ? "" : syncFailed && !mistakes ? "sync needs attention" : "there are problems in the settings files";
        const tip = (entry.hint ? K(`${entry.label} (${entry.hint})`) : entry.label) + (label ? ` (${label})` : "");
        return (
          <button
            key={name}
            className={(shown ? "open" : "") + line}
            data-tip={tip}
            aria-label={entry.label}
            aria-pressed={shown}
            aria-disabled={!dock}
            onClick={() => {
              if (!dock || moved.current) return;
              entry.open(dock);
              // The Settings card changes page after it is shown, which only its parameters say.
              setTimeout(() => update((n) => n + 1), 0);
            }}
            {...marks}
          >
            {entry.icon}
            {attention && <span className="dot" />}
          </button>
        );
      })}
      <RailTasks />
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </nav>
  );
}
