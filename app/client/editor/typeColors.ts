/** Paints what the type service says about names, kept in place while it is asked again. */
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type ViewUpdate, type DecorationSet } from "@codemirror/view";
import { jsMarks } from "./jsColors";

export type TypeColor = { from: number; to: number; kind: "function" | "global" };

const paint = StateEffect.define<TypeColor[]>();

const painted = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, transaction) {
    set = set.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(paint)) {
        set = Decoration.set(effect.value.map(({ from, to, kind }) => jsMarks[kind].range(from, to)), true);
      }
    }
    return set;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** `stale` says when something outside the file changed, so the answer may have too. */
export function typeColors(ask: (view: EditorView) => Promise<TypeColor[]>, stale: (update: ViewUpdate) => boolean) {
  const asking = ViewPlugin.define((view) => {
    let timer = 0;
    const request = (delay: number) => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const asked = view.state.doc;
        ask(view).then((found) => {
          // After more typing the offsets are old; the next request is already on its way.
          if (view.state.doc === asked) view.dispatch({ effects: paint.of(found) });
        }, () => {});
      }, delay);
    };
    request(0);
    return {
      update(update) {
        if (update.docChanged || stale(update)) request(300);
      },
      destroy: () => clearTimeout(timer),
    };
  });
  return [painted, asking];
}
