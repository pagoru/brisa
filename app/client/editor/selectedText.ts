/**
 * The selection is drawn in a layer behind the text, so a token with its own background (Markdown
 * headings and inline code) hides it. The selected text is also marked, and the mark paints the
 * selection color over those backgrounds.
 */
import { StateField } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";

const mark = Decoration.mark({ class: "cm-selectedText" });

export const selectedText = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, transaction) {
    if (!transaction.selection && !transaction.docChanged) return set;
    const ranges = transaction.state.selection.ranges.filter((r) => !r.empty).map((r) => mark.range(r.from, r.to));
    return ranges.length ? Decoration.set(ranges, true) : Decoration.none;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const theme = EditorView.theme({
  // The mark can wrap the token or sit inside it, so both get the color, the same as the layer's.
  ".cm-selectedText, .cm-selectedText *": { backgroundColor: "var(--selection)" },
});

export const selectedTextMarks = [selectedText, theme];
