/**
 * Editor shortcuts, from the keymap chosen in Settings (app/client/keymap). Extensions say what an action
 * does with `editorActions`; `actionKeymap` binds those actions to the keymap's keys.
 */
import { Facet, Prec, type Extension } from "@codemirror/state";
import { keymap, type Command, type KeyBinding } from "@codemirror/view";
import type { ActionId, Bindings } from "../keymap/bindings";

type Handler = Command | Omit<KeyBinding, "key" | "mac" | "win" | "linux">;
export type EditorActions = Partial<Record<ActionId, Handler>>;

/** What each action does in this editor. Several extensions may add their own. */
export const editorActions = Facet.define<EditorActions>();

/** Binds the editor's actions to the keys of `bindings`, ahead of CodeMirror's own keys. */
export const actionKeymap = (bindings: Bindings): Extension =>
  Prec.high(keymap.compute([editorActions], (state) =>
    state.facet(editorActions).flatMap((handlers) =>
      (Object.entries(handlers) as [ActionId, Handler][]).flatMap(([id, handler]) =>
        bindings[id].map((key): KeyBinding => ({ key, ...(typeof handler === "function" ? { run: handler } : handler) }))
      )
    )
  ));
