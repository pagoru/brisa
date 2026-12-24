/** The rail, at the right, the left or the bottom (`rail.side`): one button for each card that can be opened from it. Settings > Rail arranges it. */
import type { DockviewApi } from "dockview-react";
import { useEffect, useState } from "react";
import { ContextMenu, type MenuAt } from "./git/popups";
import { DIVIDER, FILL, railItems, railOrder, SPACE, TASKS } from "./railOrder";
import { turnOff } from "./plugins/store";
import { update as change, useSettings } from "./settings/store";
import { settings } from "./settings/schema";
import { K } from "./keys";
import { byComponent, showSettings } from "./project";
import { RailTasks } from "./RailTasks";
import { inRail, railEntries as entries, railId, railNames, railPlugin, setInRail, tasksEntry } from "./railEntries";

export function Rail({ dock }: { dock?: DockviewApi }) {
  const [, update] = useState(0);
  const [menu, setMenu] = useState<MenuAt>();
  const { values } = useSettings();
  const items = railItems(railOrder(values["rail.order"], railNames), (name) => inRail(name, values));

  useEffect(() => {
    if (!dock) return;
    const bump = () => update((n) => n + 1);
    const events = [dock.onDidAddPanel(bump), dock.onDidRemovePanel(bump), dock.onDidActivePanelChange(bump), dock.onDidLayoutFromJSON(bump)];
    bump();
    return () => events.forEach((e) => e.dispose());
  }, [dock]);

  const openMenu = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest(".rail-tasks-list")) return;
    e.preventDefault();
    const name = target.closest<HTMLElement>("[data-rail]")?.dataset.rail;
    const label = name === TASKS ? tasksEntry.label : entries.find((it) => railId(it) === name)?.label;
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        ...(name && label ? [{ label: `Hide ${label}`, run: () => setInRail(name, false) }] : []),
        ...(name && railPlugin(name) ? [{ label: `Turn Off ${label ?? name}`, run: () => void turnOff(railPlugin(name)!) }] : []),
        { label: "Plugins…", run: () => showSettings("plugins") },
        "separator",
        ...Object.entries(settings["rail.side"].options).filter(([side]) => side !== values["rail.side"])
          .map(([side, label]) => ({ label: `Move to the ${label}`, run: () => change("rail.side", side as typeof values["rail.side"]) })),
        "separator",
        { label: "Rail Settings…", run: () => showSettings("rail") },
      ],
    });
  };

  return (
    <nav className="rail" aria-label="Cards" data-tauri-drag-region="deep" onContextMenu={openMenu}>
      {items.map((name, at) => {
        if (name === DIVIDER) return <div key={at} className="rail-divider" />;
        if (name === SPACE) return <div key={at} className="rail-space" />;
        if (name === FILL) return <div key={at} className="rail-fill" />;
        if (name === TASKS) return <RailTasks key={name} dock={dock} />;
        const entry = entries.find((e) => railId(e) === name)!;
        const shown = !!dock && byComponent(dock, entry.component).some((p) => p.api.isActive);
        return (
          <button
            key={name}
            className={shown ? "open" : ""}
            data-rail={name}
            data-tauri-drag-region="false"
            data-tip={entry.hover ? undefined : entry.hint ? K(`${entry.label} (${entry.hint})`) : entry.label}
            aria-label={entry.label}
            aria-pressed={shown}
            aria-disabled={!dock}
            onClick={() => dock && entry.open(dock)}
          >
            {entry.icon}
            {entry.hover}
          </button>
        );
      })}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </nav>
  );
}
