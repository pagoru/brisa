/** closeBrackets only pairs a quote before whitespace or `)]}:;>`. Always pair it, with the cursor in the middle. */
import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const QUOTES = ["\"", "'", "`"];
const word = /[\p{L}\p{N}_$]/u;

/** "pair" inserts both quotes, "plain" inserts just the typed one, null leaves it to closeBrackets. */
export const quoteAction = (state: EditorState, from: number, text: string): "pair" | "plain" | null => {
  if (!QUOTES.includes(text)) return null;
  const before = state.sliceDoc(from - 1, from);
  const after = state.sliceDoc(from, from + 1);
  // Inside a comment or a string a quote is just text, never a pair.
  const node = syntaxTree(state).resolveInner(from, -1);
  const comment = /Comment/.test(node.name) && from > node.from;
  const string = /String|Template/.test(node.name) && !/Comment/.test(node.name) && from > node.from && from < node.to;
  if ((comment || string) && after !== text) return "plain";
  // Typing over an existing quote skips it (closeBrackets).
  if (!after || QUOTES.includes(after)) return null;
  // Whitespace and closing brackets are closeBrackets' own cases.
  if (/[\s)\]}:;>]/.test(after)) return null;
  // Apostrophes (don't), closing quotes, escapes and doubled quotes stay plain.
  if (word.test(before) || before === "\\" || QUOTES.includes(before)) return null;
  const configured = state.languageDataAt<{ brackets?: string[] }>("closeBrackets", from).some((c) => c.brackets?.includes(text));
  return configured ? "pair" : null;
};

export const pairQuotes = EditorView.inputHandler.of((view, from, to, text) => {
  const { state } = view;
  if (from !== to || state.selection.ranges.length > 1 || view.composing) return false;
  const action = quoteAction(state, from, text);
  if (!action) return false;
  view.dispatch({ changes: { from, insert: action === "pair" ? text + text : text }, selection: { anchor: from + 1 }, userEvent: "input.type" });
  return true;
});
