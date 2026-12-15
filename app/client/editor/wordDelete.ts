/** Delete-word-backward that removes a whole chunk per press (see docs/editor-word-delete.md). */
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

const WORD = /[\p{L}\p{N}_$-]/u;
const SPACE = /\s/;

/** Where a backward word delete from `pos` should start, given the text before it. */
export function wordDeleteStart(before: string): number {
  let i = before.length;
  if (i === 0) return 0;
  const ws = i;
  while (i > 0 && SPACE.test(before[i - 1])) i--;
  // Only whitespace (maybe across lines): remove just that.
  if (i === 0 || before.slice(i, ws).includes("\n")) return i;
  if (WORD.test(before[i - 1])) {
    // A dotted chain like `setup.steps.title` goes at once.
    while (i > 0) {
      if (WORD.test(before[i - 1])) i--;
      else if (before[i - 1] === "." && i > 1 && WORD.test(before[i - 2])) i--;
      else break;
    }
  } else {
    // A run of punctuation such as `")}`.
    while (i > 0 && !WORD.test(before[i - 1]) && !SPACE.test(before[i - 1])) i--;
  }
  // Also drop indentation left alone before it on the line.
  let j = i;
  while (j > 0 && (before[j - 1] === " " || before[j - 1] === "\t")) j--;
  if (j === 0 || before[j - 1] === "\n") return j;
  return i;
}

export function deleteWordBackward(view: EditorView): boolean {
  const { state } = view;
  if (state.readOnly) return false;
  const changes = state.changeByRange((range) => {
    if (!range.empty) return { changes: { from: range.from, to: range.to }, range: EditorSelection.cursor(range.from) };
    const from = range.head - Math.min(range.head, 400);
    const start = from + wordDeleteStart(state.sliceDoc(from, range.head));
    return { changes: { from: start, to: range.head }, range: EditorSelection.cursor(start) };
  });
  view.dispatch(state.update(changes, { scrollIntoView: true, userEvent: "delete.backward" }));
  return true;
}
