/** The keymap in use, from the `editor.keymap` setting. See bindings.ts for the keys themselves. */
import { MAC } from "../keys";
import { setting } from "../settings/store";
import { bindingsFor, keyLabel, matchesKey, type ActionId, type Bindings, type KeymapName } from "./bindings";

export type { ActionId } from "./bindings";

let cached: { name: KeymapName; bindings: Bindings } | undefined;

/** The keys of every action in the keymap chosen in Settings. */
export function activeBindings(): Bindings {
  const name = (setting("editor.keymap") ?? "webstorm") as KeymapName;
  if (cached?.name !== name) cached = { name, bindings: bindingsFor(name, MAC) };
  return cached.bindings;
}

export const keysOf = (id: ActionId) => activeBindings()[id];

/** Whether a keydown runs `id`, for shortcuts handled outside the editor. */
export const isAction = (e: KeyboardEvent, id: ActionId) => keysOf(id).some((key) => matchesKey(e, key, MAC));

/** The action a keydown runs among `ids`, the first that matches. */
export const actionOf = <T extends ActionId>(e: KeyboardEvent, ids: readonly T[]): T | undefined => ids.find((id) => isAction(e, id));

/** The first key of `id` for labels, such as `⇧⌘R` or `Ctrl+Shift+R`; empty when it has none. */
export const shortcut = (id: ActionId) => {
  const [key] = keysOf(id);
  return key ? keyLabel(key, MAC) : "";
};

/** `text (key)`, or just `text` when the action has no key in this keymap. */
export const withShortcut = (text: string, id: ActionId) => {
  const key = shortcut(id);
  return key ? `${text} (${key})` : text;
};

/** `text  key` for menus, or just `text` when the action has no key in this keymap. */
export const menuLabel = (text: string, id: ActionId) => {
  const key = shortcut(id);
  return key ? `${text}  ${key}` : text;
};
