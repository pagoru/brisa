/** The tab menu: pinning across views, and closing several tabs at once. */
import type { GetTabContextMenuItemsParams, IDockviewPanel } from "dockview-react";
import { showHistory } from "./project";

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

export function tabMenu({ panel, api }: GetTabContextMenuItemsParams, persist: () => void) {
  const item = (label: string, which: Which) => ({
    label,
    disabled: pick(panel, which).length === 0,
    action: () => closeTabs(panel, which),
  });
  const pinned = panel.params?.pinned === true;
  const file: string | undefined = panel.view.contentComponent === "editor" ? panel.params?.path : undefined;
  return [
    ...(file ? [{ label: "Show History", action: () => showHistory(api, file) }] : []),
    {
      label: pinned ? "Unpin from Views" : "Pin Across Views",
      action: () => {
        panel.api.updateParameters({ pinned: !pinned });
        persist();
      },
    },
    "separator" as const,
    item("Close  ⌘W", "this"),
    item("Close Others  ⌥⌘W", "others"),
    item("Close All  ⇧⌘W", "all"),
    "separator" as const,
    item("Close Tabs to the Left", "left"),
    item("Close Tabs to the Right", "right"),
  ];
}
