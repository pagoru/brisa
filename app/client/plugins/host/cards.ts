/** The panels there are, by the ids that plugins use: those of Brisa and those that plugins add. */
import type { DockviewApi, IDockviewPanel } from "dockview-react";
import type { Panel, PanelInfo, OpenOptions } from "../api/brisa";
import { activeCard, addCard, besideFiles, bring, byComponent, editorPosition, stashed } from "../../project";
import { railEntries, railId, railPlugin } from "../../railEntries";
import { byId, plugins } from "../list";
import { isOn } from "../store";
import { problem } from "./errors";
import { panels } from "./registry";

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

/** The panels of Brisa that are on, with the plugin that each one is of. */
const own = () =>
  railEntries.flatMap((entry) => {
    const id = railPlugin(railId(entry));
    return id && isOn(id) ? [{ id, title: entry.label, plugin: id, entry }] : [];
  });

export const isPanel = (root: string, id: string) =>
  panels.in(root).some(({ it }) => it.id === id) || plugins.some((it) => it.id === id && it.cards) || plugins.some((it) => it.cards?.includes(id));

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
