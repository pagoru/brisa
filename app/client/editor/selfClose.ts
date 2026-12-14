/** Typing `/` after an opening tag name or attribute completes ` />` (JSX, TSX, HTML). `>` after a void element adds no closing tag. */
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

const TAGS = new Set(["JSXSelfClosingTag", "JSXOpenTag", "OpenTag", "SelfClosingTag"]);
const NAMES = new Set(["JSXIdentifier", "JSXBuiltin", "JSXMemberExpression", "JSXNamespacedName", "TagName"]);
/** Where the end of a tag may be typed: after a name, an attribute name, a finished `{...}` or the tag itself. */
const ENDINGS = new Set([...NAMES, "JSXSelfClosingTag", "JSXStartTag", "OpenTag", "StartTag", "JSXAttribute", "Attribute", "AttributeName", "}", "JSXEscape"]);
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

/** The tag still being typed at `head`: it has no `>` yet and the caret is at its end. */
function openTag(state: EditorState, head: number) {
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, head + 1), 50);
  if (!tree) return undefined;
  const node = tree.resolveInner(head, -1);
  let tag: SyntaxNode | null = node;
  while (tag && !TAGS.has(tag.name)) tag = tag.parent;
  if (!tag || tag.from >= head || state.sliceDoc(tag.from, tag.to).endsWith(">")) return undefined;
  // Not inside a string, a comment or an unfinished value.
  if (!ENDINGS.has(node.name)) {
    const value = /AttributeValue$/.test(node.name) ? state.sliceDoc(node.from, node.to) : "";
    if (!(value.length > 1 && /^(["']).*\1$/s.test(value) && node.to <= head)) return undefined;
  }
  if (/AttributeValue$/.test(node.name) && node.to > head) return undefined;
  if (state.sliceDoc(head - 1, head) === "=") return undefined;
  // An unfinished quote.
  if (/["'`]/.test(state.sliceDoc(tag.from, head).replace(/"[^"]*"|'[^']*'|`[^`]*`/g, ""))) return undefined;
  const next = state.sliceDoc(head, head + 1);
  if (next !== "" && !/\s/.test(next)) return undefined;
  const name = tag.getChild("JSXStartTag") ? state.sliceDoc(tag.getChild("JSXStartTag")!.to, tag.to) : state.sliceDoc(tag.from + 1, tag.to);
  return { tag, name: /^[\w.:-]+/.exec(name)?.[0] ?? "" };
}

/** The text to insert for `/` at `head`, or undefined when it is not the end of an opening tag. */
export function selfClose(state: EditorState, head: number) {
  const found = openTag(state, head);
  if (!found || !found.name) return undefined;
  return /\s/.test(state.sliceDoc(head - 1, head)) ? "/>" : " />";
}

/** True when `>` at `head` ends a void element such as `<input`. */
export function endsVoid(state: EditorState, head: number) {
  const found = openTag(state, head);
  return !!found && VOID.has(found.name);
}

export const selfClosing = EditorView.inputHandler.of((view, from, to, text, insert) => {
  const { state } = view;
  if (from !== to || state.selection.ranges.length > 1 || state.readOnly || view.composing) return false;
  if (text === "/") {
    const added = selfClose(state, from);
    if (!added) return false;
    // The caret stays before ` />`, ready for attributes.
    view.dispatch({ changes: { from, insert: added }, selection: { anchor: from }, userEvent: "input.complete", scrollIntoView: true });
    return true;
  }
  if (text === ">") {
    // Plain `>`: the language's own closer would add `</input>`.
    if (endsVoid(state, from)) {
      view.dispatch(insert());
      return true;
    }
  }
  return false;
});
