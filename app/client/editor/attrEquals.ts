/**
 * Typing `=` after an attribute name in a tag writes the value too: `class=` becomes `class="|"`.
 * In JSX, attributes that take code (handlers, style, ref, booleans, props of components) get `={|}` instead.
 */
import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

/** Attributes of plain elements that hold code or a flag, not text or a number. */
const CODE = /^(on[A-Z]\w*|style|ref|key|children|dangerouslySetInnerHTML|checked|disabled|hidden|required|readOnly|selected|multiple|autoFocus|autoPlay|controls|loop|muted|open|draggable|contentEditable|spellCheck|noValidate|async|defer|inert)$/;

export type AttrEdit = { insert: string; cursor: number };

/** The edit for `=` typed at `pos`, or null when it is a plain `=`. */
export function attrEquals(state: EditorState, pos: number): AttrEdit | null {
  const next = state.sliceDoc(pos, pos + 1);
  if (next && !/[\s/>]/.test(next)) return null;
  const node = syntaxTree(state).resolveInner(pos, -1);
  let jsx = false;
  let tag: SyntaxNode | null = null;
  for (let n: SyntaxNode | null = node; n; n = n.parent) {
    // Inside `{...}`, a value or a comment the `=` is plain text.
    if (n.name === "JSXEscape" || /Comment|String|Template|AttributeValue|Expression|Block/.test(n.name)) return null;
    if (n.name === "JSXSelfClosingTag" || n.name === "JSXOpenTag") { jsx = true; tag = n; break; }
    if (n.name === "OpenTag" || n.name === "SelfClosingTag" || n.name === "StartTag") { tag = n; break; }
  }
  if (!tag || pos < tag.from) return null;
  const text = state.sliceDoc(tag.from, pos);
  if (text.endsWith(">")) return null;
  // `<tag attr=` with an attribute name right before the cursor, outside any open quote or brace.
  const match = /^<([\p{L}_$][\p{L}\p{N}_$.:-]*)([\s\S]*?)\s([\p{L}_:][\p{L}\p{N}_:.-]*)$/u.exec(text);
  if (!match) return null;
  const [, tagName, between, name] = match;
  if (/["'`{]/.test(between.replace(/("[^"]*"|'[^']*'|\{[^{}]*\})/g, ""))) return null;
  const code = jsx && (!/^[a-z]/.test(tagName) || tagName.includes(".") || CODE.test(name));
  return code ? { insert: "={}", cursor: pos + 2 } : { insert: '=""', cursor: pos + 2 };
}

export const attrValues = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== "=" || from !== to || view.composing || view.state.readOnly || view.state.selection.ranges.length > 1) return false;
  const edit = attrEquals(view.state, from);
  if (!edit) return false;
  view.dispatch({ changes: { from, insert: edit.insert }, selection: { anchor: edit.cursor }, userEvent: "input.type" });
  return true;
});
