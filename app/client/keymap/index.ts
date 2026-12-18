/** The keymap in use, from the `editor.keymap` and `editor.keymapOverrides` settings. See bindings.ts for the keys themselves. */
import { MAC } from "../keys";
import { setting } from "../settings/store";
import { bindingsFor, isPlaceKey, keyLabel, matchesKey, type ActionId, type Bindings, type KeymapName } from "./bindings";

export type { ActionId } from "./bindings";

let cached: { name: KeymapName; overrides: unknown; bindings: Bindings } | undefined;

/** The keys of every action: the keymap chosen in Settings, then the person's overrides. */
export function activeBindings(): Bindings {
  const name = (setting("editor.keymap") ?? "webstorm") as KeymapName;
  const overrides = setting("editor.keymapOverrides") ?? {};
  if (cached?.name !== name || cached.overrides !== overrides) {
    cached = { name, overrides, bindings: bindingsFor(name, MAC, overrides as Partial<Bindings>) };
  }
  return cached.bindings;
}

let paused = 0;
/** Until the returned function is called, window shortcuts do nothing: a key is being chosen. */
export function pauseShortcuts() {
  paused++;
  return () => void paused--;
}

/**
 * The action a keydown runs, if any. A keypad key bound on its own (Ctrl+NumpadSubtract) wins over the
 * same character (Ctrl+-).
 */
export function actionFor(e: KeyboardEvent): ActionId | undefined {
  if (paused) return;
  const bindings = activeBindings();
  let loose: ActionId | undefined;
  for (const id of Object.keys(bindings) as ActionId[]) {
    for (const key of bindings[id]) {
      if (!matchesKey(e, key, MAC)) continue;
      if (isPlaceKey(key)) return id;
      loose ??= id;
    }
  }
  return loose;
}

export const keysOf = (id: ActionId) => activeBindings()[id];

/** Whether a keydown runs `id`, for shortcuts handled outside the editor. */
export const isAction = (e: KeyboardEvent, id: ActionId) => actionFor(e) === id;

/** The action a keydown runs among `ids`, the first that matches. */
export const actionOf = <T extends ActionId>(e: KeyboardEvent, ids: readonly T[]): T | undefined => {
  const id = actionFor(e);
  return (ids as readonly ActionId[]).includes(id!) ? (id as T) : undefined;
};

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
