/** Typing `/` right after `<Button` or `<div` closes the tag as `<Button | />`, with the cursor ready for attributes. */
import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

/** HTML elements that never have children: only these get `/>` in plain HTML. */
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

export type SelfClose = { insert: string; cursor: number };

/** The edit for `/` typed at `pos`, or null when it is a plain slash. */
export function selfClose(state: EditorState, pos: number): SelfClose | null {
  const next = state.sliceDoc(pos, pos + 1);
  if (next && !/[\s)\]}'"`,;]/.test(next)) return null;
  const node = syntaxTree(state).resolveInner(pos, -1);
  const jsx = jsxTag(node);
  const tag = jsx ?? htmlTag(node);
  if (!tag || pos < tag.from) return null;
  const text = state.sliceDoc(tag.from, pos);
  // Unfinished tags swallow the lines below them: only blank space may follow the cursor inside the tag.
  if (text.endsWith(">") || /\S/.test(state.sliceDoc(pos, Math.max(pos, tag.to)))) return null;
  const name = /^<([\p{L}_$][\p{L}\p{N}_$.:-]*)/u.exec(text)?.[1];
  if (!name || !closed(text) || (!jsx && !VOID.has(name.toLowerCase()))) return null;
  // Only a bare name gets the gap for attributes: `<Button | />`.
  if (text === `<${name}`) return { insert: "  />", cursor: pos + 1 };
  return /\s$/.test(text) ? { insert: "/>", cursor: pos + 2 } : { insert: " />", cursor: pos + 3 };
}

function jsxTag(node: SyntaxNode): SyntaxNode | null {
  for (let n: SyntaxNode | null = node; n; n = n.parent) {
    // Inside `{...}` or a quoted value the slash is plain text.
    if (n.name === "JSXEscape" || /Comment|String|Template/.test(n.name)) return null;
    if (n.name === "JSXSelfClosingTag" || n.name === "JSXOpenTag") return n;
  }
  return null;
}

function htmlTag(node: SyntaxNode): SyntaxNode | null {
  for (let n: SyntaxNode | null = node; n; n = n.parent) {
    if (n.name === "Comment" || n.name === "CommentBlock") return null;
    if (n.name === "OpenTag" || n.name === "SelfClosingTag") return n;
  }
  return null;
}

export const selfCloseTags = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== "/" || from !== to || view.composing || view.state.readOnly || view.state.selection.ranges.length > 1) return false;
  const edit = selfClose(view.state, from);
  if (!edit) return false;
  view.dispatch({
    changes: { from, insert: edit.insert },
    selection: { anchor: edit.cursor },
    userEvent: "input.complete",
    scrollIntoView: true,
  });
  return true;
});

/** No open quote or brace: the slash would land inside an attribute value. */
function closed(text: string) {
  let quote = "", depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\" && quote !== '"') i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
  }
  return !quote && depth === 0;
}
