/** Typing `:` after an unquoted key in a JSON file wraps the key in double quotes: `name:` becomes `"name":`. */
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

export const isJsonFile = (path: string) => /\.jsonc?$/i.test(path);

const KEY = /[\p{L}\p{N}_$-]+$/u;

/** The unquoted key right before `pos`, if `:` typed there starts a property. */
export function unquotedKey(state: EditorState, pos: number): { from: number; to: number } | null {
  const line = state.doc.lineAt(pos);
  const word = KEY.exec(state.sliceDoc(line.from, pos));
  if (!word) return null;
  const from = pos - word[0].length;

  // Not inside a string or a comment.
  const inside = syntaxTree(state).resolveInner(from, 1);
  if (/String|Comment/.test(inside.name)) return null;
  const before = syntaxTree(state).resolveInner(pos, -1);
  if (/String|Comment/.test(before.name)) return null;

  // A key follows `{` or `,` (or starts the object); never a value after `:` or an array item.
  let i = from;
  while (i > 0 && /\s/.test(state.sliceDoc(i - 1, i))) i--;
  const prev = state.sliceDoc(i - 1, i);
  if (i > 0 && prev !== "{" && prev !== ",") return null;
  if (i === 0) return null;
  if (prev === ",") {
    for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(from, -1); n; n = n.parent) {
      if (n.name === "Array") return null;
      if (n.name === "Object") break;
    }
  }
  return { from, to: pos };
}

export const jsonKeys = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== ":" || from !== to || view.state.selection.ranges.length > 1 || view.composing) return false;
  const key = unquotedKey(view.state, from);
  if (!key) return false;
  // One undo step: the quotes and the colon go in together.
  view.dispatch({
    changes: [{ from: key.from, insert: '"' }, { from: key.to, insert: '":' }],
    selection: { anchor: key.to + 3 },
    userEvent: "input.type",
  });
  return true;
});
