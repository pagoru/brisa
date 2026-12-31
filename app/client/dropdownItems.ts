/** What a popup list shows and what its keys choose. No DOM here. */
import type { Choice, Item, Submenu } from "./Dropdown";

export const isSubmenu = (item: Item): item is Submenu => typeof item === "object" && "items" in item;
export const isChoice = (item: Item): item is Choice => typeof item === "object" && "run" in item;
/** An entry that the keys stop at. */
export const isEntry = (item: Item): item is Choice | Submenu => isSubmenu(item) || (isChoice(item) && !item.disabled);

/** The entries a search finds, those of submenus among the others; all of the list without one. */
export function search(items: Item[], query: string): Item[] {
  if (!query) return items;
  const words = query.toLowerCase();
  return items
    .flatMap((item) => (isSubmenu(item) ? item.items : [item]))
    .filter((item) => isChoice(item) && !item.disabled && item.label.toLowerCase().includes(words));
}
