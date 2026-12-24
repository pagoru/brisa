/** What plugins add to the menus of Brisa. */
import type { IDockviewPanel } from "dockview-react";
import { isLater, type Later, type MenuItem } from "../../git/popups";
import type { MenuItem as Item } from "../api/brisa";
import { asProblem } from "./errors";
import { changes, guarded, menus, reportError, type Menu, type Running } from "./registry";

/** Runs something of a plugin that nobody waits for. */
export function start(owner: Running | undefined, run: () => unknown) {
  const failed = (error: unknown) => (owner ? reportError(owner, asProblem(error)) : console.error(error));
  try {
    void Promise.resolve(run()).catch(failed);
  } catch (error) {
    failed(error);
  }
}

/** The items as Brisa's menus have them. What is inside another one gets its name in front. */
export function menuItems(items: Item[], owner?: Running, before = ""): MenuItem[] {
  return items.flatMap((it): MenuItem[] => {
    if (it === "separator") return before ? [] : [it];
    if (it.items) return menuItems(it.items, owner, `${before}${it.label} › `);
    const { label, run, hint, disabled, checked } = it;
    return [{ label: `${checked ? "✓ " : ""}${before}${label}`, hint, disabled: disabled || !run, run: () => run && start(owner, run) }];
  });
}

/** What plugins that answer later said the last time, for the same menu on the same thing. */
const known = new WeakMap<object, Map<string, MenuItem[]>>();
function itemsOf(owner: Running, it: object, items: Menu["items"], target: string): MenuItem[] {
  const now = guarded(owner, () => items(target) as Item[] | Promise<Item[]>) ?? [];
  if (Array.isArray(now)) return menuItems(now, owner);
  const said = known.get(it) ?? new Map<string, MenuItem[]>();
  known.set(it, said);
  const later = now.then((all) => {
    const items = menuItems(all, owner);
    said.set(target, items);
    return items;
  });
  later.catch((error) => reportError(owner, error));
  return said.get(target) ?? [{ later }];
}

/** The items that the plugins of a project add to a menu of Brisa, below a line. */
export function pluginItems(root: string, place: string, target: string): MenuItem[] {
  if (!menus.any() && !changes.any()) return [];
  // The panels of Brisa have menus of the same name.
  const added = [
    ...menus.in(root).filter(({ it }) => it.place === place).flatMap(({ owner, it }) => itemsOf(owner, it, it.items, target)),
    ...changes.in(root).filter(({ it }) => it.panel === place && it.change.menu).flatMap(({ owner, it }) => itemsOf(owner, it, it.change.menu!, target)),
  ];
  return added.length ? ["separator", ...added] : [];
}

/** The same for menus that cannot wait: what a plugin still has to say is there the next time. */
export const readyItems = (root: string, place: string, target: string) => pluginItems(root, place, target).filter((it): it is Exclude<MenuItem, Later> => !isLater(it));

/** The panel of a card, for the "tab" menu. cards.ts says it, as it knows every panel with its icon. */
export let tabOf: (card: IDockviewPanel) => string = (card) => card.id;
export const tabsFrom = (find: typeof tabOf) => void (tabOf = find);
