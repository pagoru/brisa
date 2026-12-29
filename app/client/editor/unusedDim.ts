/** Grays out names and imports the type service reports as unused, kept in place while it is asked again. */
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";

type Range = { from: number; to: number };

/** Unused: variables, imports, type parameters and destructured names (6133, 6192, 6196, 6198, 6199, 6205) and exports nothing uses (90103, Brisa's own). */
const UNUSED = new Set([6133, 6192, 6196, 6198, 6199, 6205, 90103]);

export const unusedRanges = (found: { from: number; to: number; code?: number }[], length: number): Range[] =>
  found
    .filter((d) => d.code !== undefined && UNUSED.has(d.code))
    .map(({ from, to }) => ({ from: Math.max(0, from), to: Math.min(to, length) }))
    .filter(({ from, to }) => to > from)
    .sort((a, b) => a.from - b.from);

const mark = Decoration.mark({ class: "cm-unused" });

export const dim = StateEffect.define<Range[]>();

const dimmed = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, transaction) {
    set = set.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(dim)) set = Decoration.set(effect.value.map(({ from, to }) => mark.range(from, to)), true);
    }
    return set;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const theme = EditorView.theme({
  ".cm-content .cm-unused, .cm-content .cm-unused *": {
    color: "#6f737a !important",
  },
});

export const unusedDim = [theme, dimmed];
