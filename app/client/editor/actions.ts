/**
 * Editor shortcuts, from the keymap chosen in Settings (app/client/keymap). Extensions say what an action
 * does with `editorActions`; `actionKeymap` binds those actions to the keymap's keys.
 */
import { Facet, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap, type Command, type KeyBinding } from "@codemirror/view";
import { isPlaceKey, matchesKey, type ActionId, type Bindings } from "../keymap/bindings";

type Handler = Command | Omit<KeyBinding, "key" | "mac" | "win" | "linux">;
export type EditorActions = Partial<Record<ActionId, Handler>>;

/** What each action does in this editor. Several extensions may add their own. */
export const editorActions = Facet.define<EditorActions>();

const entries = (handlers: EditorActions) => Object.entries(handlers) as [ActionId, Handler][];
const asBinding = (handler: Handler) => (typeof handler === "function" ? { run: handler } : handler);

/** Binds the editor's actions to the keys of `bindings`, ahead of CodeMirror's own keys. */
export const actionKeymap = (bindings: Bindings, mac: boolean): Extension => [
  Prec.high(keymap.compute([editorActions], (state) =>
    state.facet(editorActions).flatMap((handlers) =>
      entries(handlers).flatMap(([id, handler]) =>
        bindings[id].filter((key) => !isPlaceKey(key)).map((key): KeyBinding => ({ key, ...asBinding(handler) }))
      )
    )
  )),
  // CodeMirror reads keypad keys as their character (NumpadSubtract is -), so these are matched by place,
  // before any keymap: a keypad key bound on its own wins over the same character.
  Prec.highest(EditorView.domEventHandlers({
    keydown(event, view) {
      for (const handlers of view.state.facet(editorActions)) {
        for (const [id, handler] of entries(handlers)) {
          if (!bindings[id].some((key) => isPlaceKey(key) && matchesKey(event, key, mac))) continue;
          const { run, preventDefault } = asBinding(handler);
          if (run?.(view) || preventDefault) {
            event.preventDefault();
            return true;
          }
        }
      }
      return false;
    },
  })),
];
