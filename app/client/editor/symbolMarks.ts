/** The name under the caret gets a soft background everywhere it is used in the file, its import included. */
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";

type Range = { from: number; to: number };

const mark = Decoration.mark({ class: "cm-symbol-use" });
const paint = StateEffect.define<Range[]>();

/** Clamped to the document, as the answer may be older than the text. */
export function markRanges(found: Range[], length: number) {
  return found
    .map(({ from, to }) => ({ from: Math.max(0, from), to: Math.min(to, length) }))
    .filter(({ from, to }) => to > from)
    .sort((a, b) => a.from - b.from);
}

const painted = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, transaction) {
    // Any move of the caret or edit drops the old marks until the new answer arrives.
    if (transaction.docChanged || transaction.selection) set = Decoration.none;
    for (const effect of transaction.effects) {
      if (effect.is(paint)) {
        set = Decoration.set(markRanges(effect.value, transaction.newDoc.length).map(({ from, to }) => mark.range(from, to)), true);
      }
    }
    return set;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const theme = EditorView.theme({
  ".cm-symbol-use": { backgroundColor: "var(--symbol-use, color-mix(in srgb, var(--syn-link) 22%, transparent))", borderRadius: "2px" },
});

export const symbolMarks = (ask: (view: EditorView, offset: number) => Promise<Range[] | null>) => [
  painted,
  theme,
  ViewPlugin.fromClass(class {
    timer = 0;
    update(update: ViewUpdate) {
      if (!update.selectionSet && !update.docChanged) return;
      clearTimeout(this.timer);
      const { view } = update;
      const { head, empty } = update.state.selection.main;
      // A selection of text is the selection match's business.
      if (!empty || !update.state.wordAt(head)) return;
      this.timer = window.setTimeout(() => {
        const doc = view.state.doc;
        ask(view, head).then((found) => {
          if (found && view.state.doc === doc && view.state.selection.main.head === head) view.dispatch({ effects: paint.of(found) });
        }, () => {});
      }, 150);
    }
    destroy() {
      clearTimeout(this.timer);
    }
  }),
];
