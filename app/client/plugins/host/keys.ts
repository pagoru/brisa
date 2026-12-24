/** The keys of the commands and panels of plugins. Those of Brisa are looked at first, so they keep theirs. */
import type { DockviewApi } from "dockview-react";
import { keyLabel, matchesKey } from "../../keymap/bindings";
import { MAC } from "../../keys";
import { shortcutsPaused } from "../../keymap";
import { activeCard } from "../../project";
import { showPlugin } from "./cards";
import { runCommand } from "./brisa/window";
import { start } from "./menus";
import { commands, keysFor, panels } from "./registry";

/** Where the keyboard is, for commands that work in one place only. */
function placeNow(target: EventTarget | null, dock: DockviewApi) {
  const element = target instanceof Element ? target : undefined;
  if (element?.closest(".xterm")) return "terminal";
  if (element?.closest(".cm-editor")) return "editor";
  return activeCard(dock) ? "panel" : undefined;
}

/** Runs what a key is for. False when it is for nothing here. */
export function commandFor(root: string, e: KeyboardEvent, dock: DockviewApi): boolean {
  if (!(commands.any() || panels.any()) || shortcutsPaused()) return false;
  const place = placeNow(e.target, dock);
  const found = commands.in(root).find(({ owner, it }) =>
    (!it.in || it.in === place) && keysFor(owner, it).some((key) => matchesKey(e, key, MAC)) && it.when?.() !== false);
  if (found) return start(found.owner, () => runCommand(root, found.it.id)), true;
  const panel = panels.in(root).find(({ it }) => it.keys && matchesKey(e, it.keys, MAC));
  if (!panel) return false;
  showPlugin(dock, panel.it);
  return true;
}

/** The commands and panels of plugins, for Search Everywhere. */
export function actionsOfPlugins(root: string, dock: DockviewApi) {
  if (!commands.any() && !panels.any()) return [];
  return [
    ...commands.in(root).filter(({ it }) => it.when?.() !== false).map(({ owner, it }) => ({
      label: it.title, keys: keysFor(owner, it).map((key) => keyLabel(key, MAC))[0], run: () => start(owner, () => runCommand(root, it.id)),
    })),
    ...panels.in(root).map(({ it }) => ({ label: `Show ${it.title}`, keys: it.keys && keyLabel(it.keys, MAC), run: () => showPlugin(dock, it) })),
  ];
}
