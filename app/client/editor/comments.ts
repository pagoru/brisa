/** Comment toggling that never stacks markers: one `//` (or `{/* *\/}` in JSX) per line, one block per selection, and toggling again removes it. */
import { toggleBlockComment } from "@codemirror/commands";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type ChangeSpec, type EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { SyntaxNode, Tree } from "@lezer/common";
import { editorActions } from "./actions";

type Tokens = { line?: string; block?: { open: string; close: string } };

/** Inside a JSX tag CodeMirror reports only `{/* *\/}`, which is wrong among attributes, so JavaScript has fixed tokens. */
const JS_TOKENS = { line: "//", block: { open: "/*", close: "*/" } };

const tokensAt = (state: EditorState, pos: number): Tokens =>
  isJs(treeAt(state, pos), pos) ? JS_TOKENS : state.languageDataAt<Tokens>("commentTokens", pos)[0] ?? {};

/** The block comment (`/* ... *\/`) that contains the whole range, if any. */
function enclosingBlock(state: EditorState, from: number, to: number, open: string, close: string) {
  for (let node: any = syntaxTree(state).resolveInner(from, 1); node; node = node.parent) {
    if (node.from > from || node.to < to) continue;
    if (/Comment/.test(node.name) && state.sliceDoc(node.from, node.from + open.length) === open && state.sliceDoc(node.to - close.length, node.to) === close) {
      return { from: node.from, to: node.to };
    }
  }
  return null;
}

/** Removes the block and one padding space on each side. */
function unwrapBlock(view: EditorView, block: { from: number; to: number }, open: string, close: string) {
  const { state } = view;
  const inner = state.sliceDoc(block.from + open.length, block.to - close.length);
  const lead = inner.startsWith(" ") ? 1 : 0;
  const trail = inner.length > lead && inner.endsWith(" ") ? 1 : 0;
  view.dispatch({
    changes: [
      { from: block.from, to: block.from + open.length + lead },
      { from: block.to - close.length - trail, to: block.to },
    ],
    userEvent: "delete.uncomment",
  });
}

/** The syntax tree, parsed as far as `upto` when that is quick. */
const treeAt = (state: EditorState, upto: number) => ensureSyntaxTree(state, upto, 50) ?? syntaxTree(state);

/** True when `pos` is between JSX children, where `//` and a bare block comment would render as text. */
function inJsxChildren(tree: Tree, pos: number) {
  let node: SyntaxNode | null = tree.resolveInner(pos, 1);
  while (node && node.from === pos && node.name !== "JSXText") node = node.parent;
  return !!node && /^JSX(Text|Element|Fragment)$/.test(node.name);
}

/**
 * True when the line at `pos` needs a JSX comment. A node that starts inside the selection is commented as a whole,
 * so its inner lines (attributes, code in braces) take the style of the place where it starts.
 */
function needsJsx(tree: Tree, pos: number, selectionStart: number) {
  let start = pos;
  for (let node: SyntaxNode | null = tree.resolveInner(pos, 1); node && node.from >= selectionStart; node = node.parent) start = node.from;
  return inJsxChildren(tree, start);
}

const isJs = (tree: Tree, pos: number) => {
  for (let node: SyntaxNode | null = tree.resolveInner(pos, 1); node; node = node.parent) if (node.name === "Script") return true;
  return false;
};

/** A line that is one JSX comment: indent, `{/*`, text, `*\/}`. */
const JSX_COMMENT = /^(\s*)(\{\/\* ?)((?:(?!\*\/).)*?)( ?\*\/\})\s*$/;

/** A comment's end inside the commented text gets a backslash, so it does not end the outer comment. Returns the edits. */
function escapeEnds(text: string, at: number): ChangeSpec[] {
  return [...text.matchAll(/\*(?=\\*\/)/g)].map((m) => ({ from: at + m.index + 1, insert: "\\" }));
}

/** Takes back the backslashes of `escapeEnds`. */
function unescapeEnds(text: string, at: number): ChangeSpec[] {
  return [...text.matchAll(/\*(?=\\+\/)/g)].map((m) => ({ from: at + m.index + 1, to: at + m.index + 2 }));
}

/** The `{/* ... *\/}` between JSX children that contains the whole range, braces included. May span lines. */
function enclosingJsx(state: EditorState, from: number, to: number) {
  const tree = treeAt(state, to);
  const line = state.doc.lineAt(from);
  const first = line.from + line.text.length - line.text.trimStart().length;
  // A cursor before or on the opening `{/*` counts as inside.
  for (const at of from <= first + 3 ? [from, first + 1] : [from]) {
    for (let node: SyntaxNode | null = tree.resolveInner(Math.min(at, state.doc.length), 1); node; node = node.parent) {
      if (node.name !== "BlockComment") continue;
      if (node.parent?.name !== "JSXEscape" || node.parent.parent?.name === "JSXAttribute") break;
      const open = node.from - 1;
      const close = node.to + 1;
      if (state.sliceDoc(open, node.from) !== "{" || state.sliceDoc(node.to, close) !== "}") break;
      if ((open <= from || open === first) && close >= to) return { from: open, to: close };
      break;
    }
  }
  return null;
}

function unwrapJsx(view: EditorView, block: { from: number; to: number }) {
  const inner = view.state.sliceDoc(block.from + 3, block.to - 3);
  const lead = inner.startsWith(" ") ? 1 : 0;
  const trail = inner.length > lead && inner.endsWith(" ") ? 1 : 0;
  view.dispatch({
    changes: [
      { from: block.from, to: block.from + 3 + lead },
      ...unescapeEnds(inner, block.from + 3),
      { from: block.to - 3 - trail, to: block.to },
    ],
    userEvent: "delete.uncomment",
  });
}

/**
 * One comment per line: `//`, or `{/* *\/}` between JSX children. Removes it when every line has one, otherwise adds it
 * only where missing (never stacks).
 */
function toggleLineComment(view: EditorView, token: string): boolean {
  const { state } = view;
  const { doc } = state;
  const tree = treeAt(state, state.selection.ranges[state.selection.ranges.length - 1].to);
  const js = isJs(tree, state.selection.main.from);
  const lines = new Map<number, { from: number; text: string; at: number; jsx: boolean }>();
  for (const r of state.selection.ranges) {
    const first = doc.lineAt(r.from).number;
    const end = doc.lineAt(r.to);
    const last = r.empty || r.to > end.from ? end.number : end.number - 1;
    let start = -1;
    for (let n = first; n <= Math.max(last, first); n++) {
      const { from, text } = doc.line(n);
      if (!text.trim()) continue;
      const at = from + text.length - text.trimStart().length;
      if (start < 0) start = at;
      lines.set(n, { from, text, at, jsx: js && needsJsx(tree, at, start) });
    }
  }
  const all = [...lines.values()];
  if (!all.length) return false;
  const hasToken = (l: (typeof all)[number]) => l.text.trimStart().startsWith(token);
  const jsxMatch = (l: (typeof all)[number]) => (js ? JSX_COMMENT.exec(l.text) : null);
  const changes: ChangeSpec[] = [];
  const uncomment = all.every((l) => hasToken(l) || jsxMatch(l));
  if (uncomment) {
    for (const l of all) {
      const m = jsxMatch(l);
      if (m) {
        const inner = l.at + m[2].length;
        const end = inner + m[3].length;
        changes.push({ from: l.at, to: inner }, ...unescapeEnds(m[3], inner), { from: end, to: end + m[4].length });
      } else {
        changes.push({ from: l.at, to: l.at + token.length + (l.text[l.at - l.from + token.length] === " " ? 1 : 0) });
      }
    }
  } else {
    const missing = all.filter((l) => !(l.jsx ? jsxMatch(l) : hasToken(l)));
    // Align the `//` markers at the shallowest indent, like WebStorm.
    const indent = Math.min(...missing.filter((l) => !l.jsx).map((l) => l.at - l.from));
    for (const l of missing) {
      if (l.jsx) {
        const text = l.text.trim();
        changes.push({ from: l.at, insert: "{/* " }, ...escapeEnds(text, l.at), { from: l.at + text.length, insert: " */}" });
      } else {
        changes.push({ from: l.from + indent, insert: token + " " });
      }
    }
  }
  view.dispatch({ changes, userEvent: uncomment ? "delete.uncomment" : "input.comment" });
  return true;
}

/** Removes the block comment around the main selection, if there is one. */
function unwrapEnclosing(view: EditorView): boolean {
  const { state } = view;
  const { from, to } = state.selection.main;
  const jsx = enclosingJsx(state, from, to);
  if (jsx) {
    unwrapJsx(view, jsx);
    return true;
  }
  const { block } = tokensAt(state, from);
  const inside = block && enclosingBlock(state, from, to, block.open, block.close);
  if (inside) unwrapBlock(view, inside, block.open, block.close);
  return !!inside;
}

/** ⌘/ — line comments, or a single block where the language has no line comment. */
export function toggleComment(view: EditorView): boolean {
  const { state } = view;
  const { from, to } = state.selection.main;
  if (unwrapEnclosing(view)) return true;
  const { line } = tokensAt(state, from);
  return line ? toggleLineComment(view, line) : toggleBlockComment(view);
}

/** ⌥⌘/ — one block comment around the selection; falls back to line comments where a block would nest. */
export function toggleBlock(view: EditorView): boolean {
  const { state } = view;
  const { from, to } = state.selection.main;
  if (unwrapEnclosing(view)) return true;
  const { line, block } = tokensAt(state, from);
  if (!block) return !!line && toggleLineComment(view, line);
  const text = state.sliceDoc(from, to);
  const commentedLines = line && state.doc.lineAt(from).text.trimStart().startsWith(line);
  if (line && (from === to || text.includes(block.open) || text.includes(block.close) || commentedLines)) return toggleLineComment(view, line);
  const jsx = inJsxChildren(treeAt(state, to), from);
  if (block === JS_TOKENS.block && (jsx || state.selection.ranges.length === 1)) {
    const [open, close] = jsx ? ["{/* ", " */}"] : ["/* ", " */"];
    view.dispatch({ changes: [{ from, insert: open }, { from: to, insert: close }], userEvent: "input.comment" });
    return true;
  }
  return toggleBlockComment(view);
}

export const commentActions = editorActions.of({
  CommentByLineComment: { run: toggleComment, preventDefault: true },
  CommentByBlockComment: { run: toggleBlock, preventDefault: true },
});
