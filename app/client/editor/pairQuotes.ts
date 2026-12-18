/** closeBrackets only pairs a quote before whitespace or `)]}:;>`. Always pair it, with the cursor in the middle. */
import { ghostField } from "../ai/ghost";
import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";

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
/** Where the last typed quote went in without a partner, so that → can add it. */
let lone: number | null = null;
const loneQuote = EditorView.updateListener.of((update) => {
  if (!update.docChanged) return;
  lone = null;
  if (update.state.selection.ranges.length > 1) return;
  let count = 0;
  let at = -1;
  update.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
    count++;
    if (fromA === toA && QUOTES.includes(inserted.toString())) at = fromB;
  });
  if (count === 1 && at >= 0) lone = at;
});

// A lone quote (typed, or waiting on a dead key) becomes a pair when → is pressed.
const rightArrow = (event: KeyboardEvent, view: EditorView) => {
    if ((event.key !== "ArrowRight" && event.code !== "ArrowRight") || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
    const { state } = view;
    // The key accepts the suggestion on screen instead.
    if (state.field(ghostField, false)) return false;
    const { head, empty } = state.selection.main;
    if (lone === null || !empty || head !== lone + 1 || state.selection.ranges.length > 1) return false;
    const text = state.sliceDoc(lone, lone + 1);
    if (!QUOTES.includes(text) || state.sliceDoc(head, head + 1) === text) return false;
    const without = state.update({ changes: { from: lone, to: head } }).state;
    if (quoteAction(without, lone, text, true) !== "pair") return false;
    event.preventDefault();
    event.stopPropagation();
    lone = null;
    view.dispatch({ changes: { from: head, insert: text }, selection: { anchor: head }, userEvent: "input.type" });
    return true;
};

// CodeMirror hands no key events to its handlers while a composition is open, which is where a dead key waits.
const arrowListener = ViewPlugin.define((view) => {
  const listener = (event: KeyboardEvent) => void rightArrow(event, view);
  view.dom.addEventListener("keydown", listener, true);
  return { destroy: () => view.dom.removeEventListener("keydown", listener, true) };
});

const composedQuotes = EditorView.domEventHandlers({
  // The dead key itself (US International): it would wait for the next key, so write the quote right away.
  keydown(event, view) {
    if (!(event.key === "Dead" || event.key === "Unidentified" || event.keyCode === 229) || event.ctrlKey || event.metaKey || event.altKey || view.composing) return false;
    const text = event.code === "Quote" ? (event.shiftKey ? '"' : "'") : event.code === "Backquote" && !event.shiftKey ? "`" : "";
    const { state } = view;
    const { head, empty } = state.selection.main;
    // In strings and comments the dead key keeps making accents.
    if (!text || !empty || state.selection.ranges.length > 1 || quoteAction(state, head, text, true) !== "pair") return false;
    event.preventDefault();
    view.dispatch({ changes: { from: head, insert: text + text }, selection: { anchor: head + 1 }, userEvent: "input.type" });
    return true;
  },
  compositionend(event, view) {
    const text = event.data;
    if (!QUOTES.includes(text)) return;
    // After CodeMirror has taken the committed text in.
    setTimeout(() => {
      const { state } = view;
      const { head, empty } = state.selection.main;
      if (!empty || state.selection.ranges.length > 1 || state.sliceDoc(head - 1, head) !== text) return;
      const without = state.update({ changes: { from: head - 1, to: head } }).state;
      if (quoteAction(without, head - 1, text, true) !== "pair") return;
      view.dispatch({ changes: { from: head, insert: text }, selection: { anchor: head }, userEvent: "input.type" });
    }, 50);
  },
});

const typedQuotes = EditorView.inputHandler.of((view, from, to, text) => {
  const { state } = view;
  if (from !== to || state.selection.ranges.length > 1 || view.composing) return false;
  const action = quoteAction(state, from, text);
  if (!action) return false;
  view.dispatch({ changes: { from, insert: action === "pair" ? text + text : text }, selection: { anchor: from + 1 }, userEvent: "input.type" });
  return true;
});

export const pairQuotes = [typedQuotes, loneQuote, arrowListener, composedQuotes];
