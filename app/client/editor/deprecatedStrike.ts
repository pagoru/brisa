/** Draws a line through names the type service reports as deprecated, kept in place while it is asked again. */
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { whenIdle } from "../typing";

type Range = { from: number; to: number };

const mark = Decoration.mark({ class: "cm-deprecated" });

const theme = EditorView.theme({
  ".cm-content .cm-deprecated, .cm-content .cm-deprecated *": {
    textDecoration: "line-through",
    textDecorationThickness: "1px",
    textDecorationColor: "color-mix(in srgb, currentColor 70%, transparent)",
  },
});

/** Clamped to the document, as the answer may be older than the text. */
export function strikeRanges(found: Range[], length: number) {
  return found
    .map(({ from, to }) => ({ from: Math.max(0, from), to: Math.min(to, length) }))
    .filter(({ from, to }) => to > from)
    .sort((a, b) => a.from - b.from);
}

const paint = StateEffect.define<Range[]>();

const painted = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, transaction) {
    set = set.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(paint)) {
        const length = transaction.newDoc.length;
        set = Decoration.set(strikeRanges(effect.value, length).map(({ from, to }) => mark.range(from, to)), true);
      }
    }
    return set;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** `stale` says when something outside the file changed, so the answer may have too. */
export function strikeDeprecated(ask: (view: EditorView) => Promise<Range[]>, stale: (update: ViewUpdate) => boolean) {
  const asking = ViewPlugin.define((view) => {
    let timer = 0;
    const request = (delay: number) => {
      clearTimeout(timer);
      // Painting waits for a pause in typing, so the type service stays free for completion.
      timer = window.setTimeout(async () => {
        await whenIdle();
        const asked = view.state.doc;
        ask(view).then((found) => {
          if (view.state.doc === asked) view.dispatch({ effects: paint.of(found) });
        }, () => {});
      }, delay);
    };
    request(0);
    return {
      update(update: ViewUpdate) {
        if (update.docChanged || stale(update)) request(300);
      },
      destroy: () => clearTimeout(timer),
    };
  });
  return [theme, painted, asking];
}
