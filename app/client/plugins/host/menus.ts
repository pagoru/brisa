/** What plugins add to the menus of Brisa. */
import type { IDockviewPanel } from "dockview-react";
import type { MenuItem } from "../../git/popups";
import type { MenuItem as Item } from "../api/brisa";
import { asProblem } from "./errors";
import { guarded, menus, reportError, type Running } from "./registry";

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

/** The items that the plugins of a project add to a menu of Brisa, below a line. */
export function pluginItems(root: string, place: string, target: string): MenuItem[] {
  if (!menus.any()) return [];
  const added = menus.in(root)
    .filter(({ it }) => it.place === place)
    .flatMap(({ owner, it }) => menuItems(guarded(owner, () => it.items(target)) ?? [], owner));
  return added.length ? ["separator", ...added] : [];
}

/** The panel of a card, for the "tab" menu. cards.ts says it, as it knows every panel with its icon. */
export let tabOf: (card: IDockviewPanel) => string = (card) => card.id;
export const tabsFrom = (find: typeof tabOf) => void (tabOf = find);
