/** The buttons that plugins have in the rail: one for each panel they add, and those that are no panel. */
import { frontRoot } from "./projects";
import type { RailEntry } from "../../railEntries";
import { activeCard } from "../../project";
import { panelOfCard, showPlugin } from "./cards";
import { iconFor } from "./kit";
import { start } from "./menus";
import { hiddenRail, panels, railButtons, useRegistry } from "./registry";
import { keyLabel } from "../../keymap/bindings";
import { MAC } from "../../keys";

/** How it is named in `rail.order`, apart from those of Brisa. */
export const railName = (id: string) => `plugin:${id}`;
export const isPluginName = (name: string) => name.startsWith("plugin:");

export function pluginEntries(root = frontRoot() ?? ""): RailEntry[] {
  const added = panels.any() ? panels.in(root).filter(({ it }) => it.rail !== false) : [];
  const buttons = railButtons.any() ? railButtons.in(root) : [];
  return [
    ...added.map(({ owner, it }): RailEntry => ({
      id: railName(it.id), component: "plugin", panel: it.id, label: it.title, about: it.about ?? `From the plugin ${owner.id}`, hint: it.keys && keyLabel(it.keys, MAC),
      icon: iconFor(it.icon ?? "star", owner), open: (dock) => showPlugin(dock, it), active: (dock) => !!activeCard(dock) && panelOfCard(activeCard(dock)!) === it.id,
    })),
    ...buttons.map(({ owner, it }): RailEntry => ({
      id: railName(`${owner.id}.${it.id}`), component: "plugin", panel: it.id, label: it.title, about: `From the plugin ${owner.id}`,
      icon: iconFor(it.icon, owner), open: () => start(owner, it.run), active: () => false,
    })),
  ];
}
export function usePluginEntries(root?: string) {
  useRegistry();
  return pluginEntries(root);
}
/** The panels whose button a plugin hides. */
export const hiddenBy = (root: string) => new Set(hiddenRail.any() ? hiddenRail.in(root).map(({ it }) => it) : []);
