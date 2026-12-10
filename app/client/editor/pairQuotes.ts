/** closeBrackets skips a quote typed before a word character. Always pair it, with the cursor in the middle. */
import { EditorView } from "@codemirror/view";

const QUOTES = ["\"", "'", "`"];
const word = /[\p{L}\p{N}_$]/u;

export const pairQuotes = EditorView.inputHandler.of((view, from, to, text) => {
  const { state } = view;
  if (!QUOTES.includes(text) || from !== to || state.selection.ranges.length > 1 || view.composing) return false;
  const before = state.sliceDoc(from - 1, from);
  const after = state.sliceDoc(from, from + 1);
  // Only the case closeBrackets declines: a word right after the cursor. Everything else keeps its behavior.
  if (!after || !word.test(after)) return false;
  // Apostrophes (don't), closing quotes, escapes and doubled quotes stay plain.
  if (word.test(before) || before === "\\" || QUOTES.includes(before)) return false;
  const configured = state.languageDataAt<{ brackets?: string[] }>("closeBrackets", from).some((c) => c.brackets?.includes(text));
  if (!configured) return false;
  view.dispatch({ changes: { from, insert: text + text }, selection: { anchor: from + 1 }, userEvent: "input.type" });
  return true;
});
