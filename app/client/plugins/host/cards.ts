/** The panels there are, by the ids that plugins use: those of Brisa and those that plugins add. */
import { openRoots, projectOf } from "./projects";
import type { DockviewApi, IDockviewPanel } from "dockview-react";
import type { Panel, PanelInfo, OpenOptions } from "../api/brisa";
import { activeCard, addCard, besideFiles, bring, byComponent, editorPosition, opensWith, rootOf, stashed } from "../../project";
import { railEntries, railId, railPlugin } from "../../railEntries";
import { byId, plugins } from "../list";
import { isOn } from "../store";
import { problem } from "./errors";
import { matchesGlob } from "./glob";
import { tabsFrom } from "./menus";
import { languages, openers, panels } from "./registry";

export const COMPONENT = "plugin";
/** A card of a panel that a plugin adds. What follows the id tells apart the ones that can be open more than once. */
export const cardId = (panel: string, key?: unknown) => `plugin:${panel}${key === undefined ? "" : `:${key}`}`;

/** The panel of a kind of card: `files` is `project`, and `history` is itself. */
export function panelOf(component: string, params?: Record<string, unknown>): string {
  if (component === COMPONENT) return String(params?.panel);
  const entry = railEntries.find((it) => it.component === component);
  return (entry && railPlugin(railId(entry))) ?? component;
}
export const panelOfCard = (card: IDockviewPanel) => panelOf(card.view.contentComponent ?? "", card.params);
tabsFrom(panelOfCard);

/** The panels of Brisa that are on, with the plugin that each one is of. */
const own = () =>
  railEntries.flatMap((entry) => {
    const id = railPlugin(railId(entry));
    return id && isOn(id) ? [{ id, title: entry.label, plugin: id, entry }] : [];
  });

export const isPanel = (root: string, id: string) =>
  panels.in(root).some(({ it }) => it.id === id) || plugins.some((it) => it.id === id && it.cards) || plugins.some((it) => it.cards?.includes(id));

/** Whether this is a kind of card that a plugin of Brisa draws. */
export const isCard = (component: string) => plugins.some((it) => it.cards?.includes(component));

const cardsOf = (dock: DockviewApi, id: string) => dock.panels.filter((card) => panelOfCard(card) === id);
export const openCard = (dock: DockviewApi, id: string) => {
  const cards = cardsOf(dock, id);
  return cards.find((it) => !stashed(it) && it.api.isVisible) ?? cards.find((it) => !stashed(it)) ?? cards[0];
};

export function listPanels(root: string, dock: DockviewApi): PanelInfo[] {
  const at = (id: string) => {
    const cards = cardsOf(dock, id).filter((it) => !stashed(it));
    return { open: cards.length > 0, shown: cards.some((it) => it.api.isVisible) };
  };
  return [
    ...own().map(({ id, title, plugin }) => ({ id, title, plugin, ...at(id) })),
    ...panels.in(root).map(({ owner, it }) => ({ id: it.id, title: it.title, plugin: owner.id, ...at(it.id) })),
  ];
}

const sides = { left: "left", right: "right", bottom: "below" } as const;

/** Opens the panel of a plugin, or brings it to the front. */
export function showPlugin(dock: DockviewApi, it: Panel, { place = it.place, params = {}, focus = true }: OpenOptions = {}) {
  const id = cardId(it.id, it.many ? params.key ?? 1 : undefined);
  const open = dock.getPanel(id);
  if (open) {
    bring(dock, open);
    if (Object.keys(params).length) open.api.updateParameters({ params });
    if (focus) open.api.setActive();
    return;
  }
  const side = place && place !== "editor" ? place : undefined;
  const position = side === "bottom" ? besideFiles(dock, "below") : side ? { direction: sides[side] } : editorPosition(dock) ?? undefined;
  const active = activeCard(dock);
  addCard(dock, {
    id, component: COMPONENT, title: it.title, params: { panel: it.id, params },
    position: (position ?? (active ? { referencePanel: active, direction: "within" } : undefined)) as never,
    initialWidth: 320, initialHeight: 260, inactive: !focus,
  });
  if (!side) byComponent(dock, "empty").forEach((card) => card.api.close());
}

/** Closes the panels of a plugin that is turned off. While it starts again, they stay. */
export function closePanelsOf(plugin: string) {
  for (const root of openRoots()) {
    const dock = projectOf(root)!.dock;
    for (const { owner, it } of panels.in(root)) if (owner.id === plugin) cardsOf(dock, it.id).forEach((card) => card.api.close());
  }
}

const openerOf = (root: string, path: string) => {
  if (!openers.any() && !languages.any()) return;
  const short = path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
  const id = openers.in(root).filter(({ it }) => matchesGlob(short, it.pattern)).at(-1)?.it.panel ??
    languages.in(root).find(({ it }) => it.panel && it.files.some((pattern) => matchesGlob(short, pattern)))?.it.panel;
  return id === undefined ? undefined : panels.in(root).find(({ it }) => it.id === id)?.it;
};
/** Whether a file opens in a panel of a plugin instead of the editor. */
export const opensElsewhere = (root: string, path: string) => !!openerOf(root, path);
opensWith((dock, path) => {
  const root = rootOf.get(dock);
  const panel = root && openerOf(root, path);
  if (!root || !panel) return false;
  showPlugin(dock, panel, { params: { path: path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path, key: path } });
  return true;
});

export function showPanel(root: string, dock: DockviewApi, id: string, options?: OpenOptions) {
  const added = panels.in(root).find(({ it }) => it.id === id);
  if (added) return showPlugin(dock, added.it, options);
  const mine = own().find((it) => it.id === id);
  if (mine) {
    mine.entry.open(dock);
    if (options?.params) openCard(dock, id)?.api.updateParameters(options.params);
    return;
  }
  const off = byId(id);
  throw problem("not-found", off?.cards ? `${off.name} is turned off` : `There is no panel “${id}”`);
}
