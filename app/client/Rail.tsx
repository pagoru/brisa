/** The rail at the right: one button for each card that can be opened from it. */
import type { DockviewApi } from "dockview-react";
import { useEffect, useState } from "react";
import { ContextMenu, type MenuAt } from "./git/popups";
import { addDivider, addSpace, DIVIDER, moveEntry, railOrder, railText, removeEntry, SPACE } from "./railOrder";
import { setShared, useSettings } from "./settings/store";
import { K } from "./keys";
import { byComponent } from "./project";

import { railEntries as entries, railNames as names } from "./railEntries";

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

  const drop = (to: number) => {
    if (dragging !== undefined && to !== dragging && to !== dragging + 1) save(moveEntry(order, dragging, to));
    setDragging(undefined);
    setOver(undefined);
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
    <nav className="rail" aria-label="Cards" onDragOver={(e) => e.preventDefault()} onDrop={() => drop(order.length)}>
      {order.map((name, at) => {
        const marks = {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            e.dataTransfer.effectAllowed = "move";
            setDragging(at);
          },
          onDragEnd: () => (setDragging(undefined), setOver(undefined)),
          onDragOver: (e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const box = e.currentTarget.getBoundingClientRect();
            setOver(e.clientY < box.top + box.height / 2 ? at : at + 1);
          },
          onDrop: (e: React.DragEvent) => (e.stopPropagation(), drop(over ?? at)),
          onContextMenu: (e: React.MouseEvent) => menuAt(e, at),
        };
        const line = over === at && dragging !== undefined ? " before" : over === at + 1 && at === order.length - 1 && dragging !== undefined ? " after" : "";
        if (name === DIVIDER) return <div key={at} className={"rail-divider" + line} {...marks} />;
        if (name === SPACE) return <div key={at} className={"rail-space" + line} {...marks} />;
        const entry = entries.find((e) => e.component === name)!;
        const shown = !!dock && byComponent(dock, entry.component).some((p) => p.api.isActive);
        const tip = entry.hint ? K(`${entry.label} (${entry.hint})`) : entry.label;
        return (
          <button
            key={name}
            className={(shown ? "open" : "") + line}
            data-tip={tip}
            aria-label={entry.label}
            aria-pressed={shown}
            disabled={!dock}
            onClick={() => dock && entry.open(dock)}
            {...marks}
          >
            {entry.icon}
          </button>
        );
      })}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </nav>
  );
}
