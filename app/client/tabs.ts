/** Closing several tabs of a card at once: the tab menu and its shortcuts. */
import type { GetTabContextMenuItemsParams, IDockviewPanel } from "dockview-react";

type Which = "this" | "others" | "left" | "right" | "all";

function pick(panel: IDockviewPanel, which: Which) {
  const all = [...panel.group.panels];
  const at = all.indexOf(panel);
  if (which === "this") return [panel];
  if (which === "left") return all.slice(0, at);
  if (which === "right") return all.slice(at + 1);
  return which === "all" ? all : all.filter((p) => p !== panel);
}

export function closeTabs(panel: IDockviewPanel, which: Which) {
  // The tab that stays comes to the front first.
  if (which !== "all" && which !== "this") panel.api.setActive();
  for (const p of pick(panel, which)) p.api.close();
}

export function tabMenu({ panel }: GetTabContextMenuItemsParams) {
  const item = (label: string, which: Which) => ({
    label,
    disabled: pick(panel, which).length === 0,
    action: () => closeTabs(panel, which),
  });
  return [
    item("Close  ⌘W", "this"),
    item("Close Others  ⌥⌘W", "others"),
    item("Close All  ⇧⌘W", "all"),
    "separator" as const,
    item("Close Tabs to the Left", "left"),
    item("Close Tabs to the Right", "right"),
  ];
}
