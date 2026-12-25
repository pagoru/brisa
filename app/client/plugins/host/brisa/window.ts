import type { Clipboard as Clip, Commands, Hooks, Layout, Menus, Panels, PanelRef, RailApi, Slots, Theme, View, Views, Window as Win } from "../../api/brisa";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openOutside } from "../../../backend";
import { hideStash } from "../../../project";
import { isMinimized, toggleMaximize, toggleMinimize } from "../../../minimize";
import { onSettings, setting, update } from "../../../settings/store";
import { changeGlobal, globalViews, removeView } from "../../../views/store";
import { spaced, toGrid, visible, withoutCards, type Layout as Saved } from "../../../views/layout";
import { byId } from "../../list";
import { cardsOff, isOn } from "../../store";
import { builtIn, runBuiltIn } from "../actions";
import { cardId, isCard, isPanel, listPanels, openCard, showPanel } from "../cards";
import { asked, problem } from "../errors";
import { through } from "../hooks";
import * as registry from "../registry";
import { SLOTS } from "../slots";
import { stateOf } from "../state";
import { windowOf, type Context } from "./context";

const { guarded, owned } = registry;

export function createPanels({ run }: Context): Panels {
  const { root } = run;
  const dockNow = () => windowOf(root).dock;
  const list = () => listPanels(root, dockNow());
  const refOf = (id: string): PanelRef | undefined => {
    const info = () => list().find((it) => it.id === id) ?? { id, title: "", plugin: "", open: false, shown: false };
    const card = () => {
      const found = openCard(dockNow(), id);
      if (!found) throw problem("not-found", `The panel “${id}” is closed`);
      return found;
    };
    if (!openCard(dockNow(), id)) return;
    return {
      id,
      plugin: info().plugin,
      get title() { return card().title ?? info().title; },
      get open() { return info().open; },
      get shown() { return info().shown; },
      setTitle: (title) => card().api.setTitle(title),
      setBadge: (badge) => registry.setBadge(run, id, badge),
      reveal: async (item) => {
        card().api.setActive();
        window.dispatchEvent(new CustomEvent("brisa:reveal", { detail: { root, panel: id, item } }));
      },
      maximize: (on) => {
        const { group } = card();
        if (group.api.isMaximized() !== on) toggleMaximize(dockNow(), group);
      },
      minimize: (on) => {
        const { group } = card();
        if (isMinimized(group) !== on) toggleMinimize(group);
      },
      focus: () => card().api.setActive(),
    };
  };
  return {
    add: (panel) => {
      if (byId(run.id) && isCard(panel.id)) return registry.cards.add(run, panel);
      if (isPanel(root, panel.id) && registry.panels.in(root).every(({ it, owner }) => it.id !== panel.id || owner.id !== run.id)) throw problem("busy", `There is already a panel “${panel.id}”`);
      return registry.panels.add(run, panel);
    },
    open: (id, options) => through(root, "panels.open", async (id, options) => showPanel(root, dockNow(), id, options), id, options),
    close: async (id) => {
      const dock = dockNow();
      dock.panels.filter((it) => it.id === cardId(id) || it.id.startsWith(`${cardId(id)}:`)).forEach((it) => it.api.close());
      if (!registry.panels.in(root).some(({ it }) => it.id === id)) openCard(dock, id)?.api.close();
    },
    get: refOf,
    list,
    change: (panel, change) => registry.changes.add(run, { panel, change }),
    onChange: (heard) => {
      const { dock } = windowOf(root);
      let last = JSON.stringify(list()), waiting = false;
      const look = () => {
        if (waiting) return;
        waiting = true;
        setTimeout(() => {
          waiting = false;
          if (!run.live) return;
          const all = list(), text = JSON.stringify(all);
          if (text === last) return;
          last = text;
          guarded(run, () => heard(all));
        });
      };
      const offs = [dock.onDidLayoutChange(look), dock.onDidActivePanelChange(look)];
      const off = registry.onRegistry(look);
      return owned(run, () => (offs.forEach((it) => it.dispose()), off()));
    },
  };
}

export function createCommands({ run }: Context, named: string[]): Commands {
  const { root } = run;
  return {
    add: (command) => {
      const id = command.id.startsWith(`${run.id}.`) ? command.id : `${run.id}.${command.id}`;
      return registry.commands.add(run, { ...command, id });
    },
    run: async (id, input) => {
      // What another plugin does goes with the permissions of that one, so people see its name first.
      const owner = registry.commands.in(root).find(({ it }) => it.id === id)?.owner.id;
      const free = !owner || owner === run.id || !!byId(owner) || run.changes === "any" || named.includes(owner);
      if (!free) throw problem("not-allowed", `“${owner}” must be in “requires” or “optional” of plugin.json`);
      return runCommand(root, id, input);
    },
    list: () => [
      ...builtIn(root),
      ...registry.commands.in(root).map(({ owner, it }) => ({ id: it.id, title: it.title, keys: registry.keysFor(owner, it) })),
    ],
  };
}

/** Runs any command, of Brisa or of a plugin, with the hooks around it. */
export const runCommand = (root: string, id: string, input?: unknown) =>
  through(root, "commands.run", async (id, input) => {
    const found = registry.commands.in(root).find(({ it }) => it.id === id);
    if (found && found.it.when?.() !== false) return void (await found.it.run(input));
    if (found) throw problem("not-allowed", `${found.it.title} is off now`);
    if (!runBuiltIn(root, id)) throw problem("not-found", `There is no command “${id}”`);
  }, id, input);

export const createMenus = ({ run }: Context): Menus => ({ add: (place, items) => registry.menus.add(run, { place, items }) });

export const createSlots = ({ run }: Context): Slots => ({
  add: (slot, render, { order = 0 } = {}) => registry.slots.add(run, { slot, render, order }),
  define: (slot, about) => registry.definedSlots.add(run, { slot, about }),
  list: () => [
    ...Object.entries(SLOTS).map(([name, about]) => ({ name, about, plugin: "brisa" })),
    ...registry.definedSlots.in(run.root).map(({ owner, it }) => ({ name: it.slot, about: it.about, plugin: owner.id })),
  ],
});

export function createHooks({ run }: Context): Hooks {
  const add = (at: "before" | "after" | "around") => (name: string, hook: unknown) => {
    // People see what a plugin changes before they turn it on, so it cannot hook in silence.
    if (run.changes !== "any" && !run.changes.includes(name)) throw problem("not-allowed", `“${name}” must be in “changes” of plugin.json, with what the hook does`);
    return registry.hooks.add(run, { name, at, run: hook } as registry.Hook);
  };
  return { before: add("before"), after: add("after"), around: add("around") } as Hooks;
}

export function createWindow({ run }: Context): Win {
  const own = getCurrentWindow();
  return {
    header: (parts) => registry.headerParts.add(run, parts),
    replaceHeader: (render) => registry.headers.add(run, render),
    title: (text) => registry.titles.add(run, text),
    maximize: async (on) => asked(on ? own.maximize() : own.unmaximize()),
    fullscreen: async (on) => asked(own.setFullscreen(on)),
    focused: stateOf(() => document.hasFocus(), (changed) => {
      window.addEventListener("focus", changed);
      window.addEventListener("blur", changed);
      return owned(run, () => {
        window.removeEventListener("focus", changed);
        window.removeEventListener("blur", changed);
      });
    }),
    openOutside: async (address) => asked(openOutside(address)),
  };
}

export function createRail({ run }: Context): RailApi {
  return {
    side: stateOf(() => (setting("rail.enabled") ? setting("rail.side") : "off") as "right", (changed) => owned(run, onSettings(changed)), (side: "right" | "left" | "bottom" | "off") => {
      update("rail.enabled", side !== "off");
      if (side !== "off") update("rail.side", side);
    }),
    add: (button) => registry.railButtons.add(run, button),
    badge: (id, badge) => registry.setBadge(run, id, badge),
    hide: (id) => registry.hiddenRail.add(run, id),
    replace: (render) => registry.rails.add(run, render),
  };
}

export function createViews({ run }: Context): Views {
  const { root } = run;
  /** The ones of every project are in a file, so they are read before the plugin starts and followed. */
  const all = (): View[] => {
    const { own } = windowOf(root).views();
    const global = globalViews().filter((it) => !own.some((other) => other.name === it.name));
    return [...global.map((it) => ({ it, everywhere: true })), ...own.map((it) => ({ it, everywhere: false }))]
      .map(({ it, everywhere }) => ({ id: it.id, name: it.name, icon: it.icon, everywhere }));
  };
  const live = () => {
    const { dock } = windowOf(root);
    if (dock.hasMaximizedGroup()) dock.exitMaximizedGroup();
    return dock.toJSON() as unknown as Saved;
  };
  return {
    list: all,
    current: () => all().find((it) => it.id === windowOf(root).views().current),
    show: async (id) => {
      if (!all().some((it) => it.id === id)) throw problem("not-found", `There is no view “${id}”`);
      if (!isOn("views")) throw problem("not-found", "Views is turned off");
      window.dispatchEvent(new CustomEvent("brisa:show-view", { detail: { root, id } }));
    },
    save: async (name, { icon = "layout", everywhere = false } = {}) => {
      const open = windowOf(root);
      const view = { id: crypto.randomUUID(), name, icon, grid: toGrid(visible(live())) };
      if (everywhere) await changeGlobal((list) => [...list, view]);
      const now = open.views();
      open.setViews({ ...now, own: everywhere ? now.own : [...now.own, view], current: view.id });
      return { id: view.id, name, icon, everywhere };
    },
    remove: async (id) => {
      const open = windowOf(root), now = open.views();
      const view = [...now.own, ...globalViews()].find((it) => it.id === id);
      if (!view) throw problem("not-found", `There is no view “${id}”`);
      open.setViews(await removeView(now, view));
    },
    layout: () => visible(live()) as unknown as Layout,
    setLayout: async (layout) => {
      const { dock } = windowOf(root), before = live();
      try {
        dock.fromJSON(spaced(withoutCards(layout as unknown as Saved, cardsOff())) as never, { reuseExistingPanels: true });
      } catch (error) {
        dock.fromJSON(before as never, { reuseExistingPanels: true });
        throw problem("failed", `This layout cannot be shown: ${error}`);
      }
      hideStash(dock);
    },
  };
}

export const createClipboard = ({ need }: Context): Clip => ({
  read: async () => (need("clipboard"), asked(navigator.clipboard.readText())),
  write: async (text) => asked(navigator.clipboard.writeText(text)),
});

export function createTheme({ run }: Context): Theme {
  const now = () => ({ id: document.documentElement.dataset.theme ?? "darcula", dark: document.documentElement.dataset.theme !== "light" });
  let last = now();
  const read = () => {
    const next = now();
    return next.id === last.id ? last : (last = next);
  };
  return {
    current: stateOf(read, (changed) => owned(run, onSettings(changed))),
    add: (theme) => registry.themes.add(run, theme),
    addScheme: (id, scheme) => registry.schemes.add(run, { id, scheme }),
    addIcons: (icons) => {
      const offs = Object.entries(icons).map(([pattern, icon]) => registry.fileIcons.add(run, { pattern, icon }));
      return () => offs.forEach((off) => off());
    },
    css: (css) => registry.styles.add(run, css),
    color: (name) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim(),
  };
}
