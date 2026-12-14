/** closeBrackets only pairs a quote before whitespace or `)]}:;>`. Always pair it, with the cursor in the middle. */
import { syntaxTree } from "@codemirror/language";
import { EditorState, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const QUOTES = ["\"", "'", "`"];
const word = /[\p{L}\p{N}_$]/u;

/** "pair" inserts both quotes, "plain" inserts just the typed one, null leaves it to closeBrackets. */
export const quoteAction = (state: EditorState, from: number, text: string, composed = false): "pair" | "plain" | null => {
  if (!QUOTES.includes(text)) return null;
  const before = state.sliceDoc(from - 1, from);
  const after = state.sliceDoc(from, from + 1);
  // Inside a comment or a string a quote is just text, never a pair.
  const node = syntaxTree(state).resolveInner(from, -1);
  const comment = /Comment/.test(node.name) && from > node.from;
  const string = /String|Template/.test(node.name) && !/Comment/.test(node.name) && from > node.from && from < node.to;
  if ((comment || string) && after !== text) return "plain";
  // Typing over an existing quote skips it (closeBrackets).
  if (QUOTES.includes(after) || (!after && !composed)) return null;
  // Whitespace and closing brackets are closeBrackets' own cases.
  // Composed quotes (dead keys) never went through closeBrackets, so they take those cases too.
  if (!composed && /[\s)\]}:;>]/.test(after)) return null;
  // Apostrophes (don't), closing quotes, escapes and doubled quotes stay plain.
  if (word.test(before) || before === "\\" || QUOTES.includes(before)) return null;
  const configured = state.languageDataAt<{ brackets?: string[] }>("closeBrackets", from).some((c) => c.brackets?.includes(text));
  return configured ? "pair" : null;
};

/**
 * Dead keys (US International, Spanish...) deliver the quote as composition text, which neither closeBrackets nor
 * the handler below sees. When the composition ends, add the closing quote after it.
 */
let composed: { from: number; text: string } | null = null;
const composedQuotes = [
  EditorView.updateListener.of((update) => {
    if (!update.docChanged) return;
    if (composed) composed.from = update.changes.mapPos(composed.from, -1);
    if (update.state.selection.ranges.length > 1) return;
    if (!update.transactions.some((tr) => /^input\.type\.compose/.test(tr.annotation(Transaction.userEvent) ?? ""))) return;
    let quote: { from: number; text: string } | null = null;
    let count = 0;
    update.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
      count++;
      if (fromA === toA && QUOTES.includes(inserted.toString())) quote = { from: fromA, text: inserted.toString() };
    });
    if (count !== 1 || !quote) return;
    const q = quote as { from: number; text: string };
    composed = quoteAction(update.startState, q.from, q.text, true) === "pair" ? q : null;
  }),
  EditorView.domEventHandlers({
    compositionend(_event, view) {
      const pending = composed;
      composed = null;
      if (!pending) return;
      setTimeout(() => {
        const { state } = view;
        const { from, text } = pending;
        // Still just that quote, with the caret after it.
        if (state.sliceDoc(from, from + 1) !== text || state.selection.main.head !== from + 1 || !state.selection.main.empty) return;
        view.dispatch({ changes: { from: from + 1, insert: text }, selection: { anchor: from + 1 }, userEvent: "input.type" });
      }, 0);
    },
  }),
];

const typedQuotes = EditorView.inputHandler.of((view, from, to, text) => {
  const { state } = view;
  if (from !== to || state.selection.ranges.length > 1 || view.composing) return false;
  const action = quoteAction(state, from, text);
  if (!action) return false;
  view.dispatch({ changes: { from, insert: action === "pair" ? text + text : text }, selection: { anchor: from + 1 }, userEvent: "input.type" });
  return true;
});

export const pairQuotes = [typedQuotes, composedQuotes];
