/** Comment toggling that never stacks markers: one `//` per line, one block per selection, and toggling again removes it. */
import { toggleBlockComment } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { type ChangeSpec, type EditorState } from "@codemirror/state";
import type { EditorView, KeyBinding } from "@codemirror/view";

type Tokens = { line?: string; block?: { open: string; close: string } };

const tokensAt = (state: EditorState, pos: number): Tokens =>
  (state.languageDataAt<Tokens>("commentTokens", pos)[0] ?? {});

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

/** True when the line starts in JSX children (text or a nested element), where `//` would render as text. */
function inJsxChildren(state: EditorState, pos: number) {
  let node: any = syntaxTree(state).resolveInner(pos, 1);
  if (node.name === "JSXText") return true;
  while (node && node.from === pos && !/^JSX(Element|Fragment)$/.test(node.name)) node = node.parent;
  return !!node && node.from === pos && /^JSX(Element|Fragment)$/.test(node.parent?.name ?? "");
}

const JSX_COMMENT = /^(\s*)\{\/\*\s?(.*?)\s?\*\/\}\s*$/;

function toggleJsx(view: EditorView): boolean {
  const { state } = view;
  const lines = new Set<number>();
  for (const r of state.selection.ranges) {
    for (let n = state.doc.lineAt(r.from).number; n <= state.doc.lineAt(r.to).number; n++) lines.add(n);
  }
  const all = [...lines].map((n) => state.doc.line(n)).filter((l) => l.text.trim());
  if (!all.length || !all.every((l) => inJsxChildren(state, l.from + l.text.length - l.text.trimStart().length) || JSX_COMMENT.test(l.text))) {
    return false;
  }
  const uncomment = all.every((l) => JSX_COMMENT.test(l.text));
  const changes: ChangeSpec[] = all.map((l) => {
    const m = JSX_COMMENT.exec(l.text);
    if (uncomment && m) return { from: l.from, to: l.to, insert: `${m[1]}${m[2]}` };
    const indent = /^\s*/.exec(l.text)![0];
    return { from: l.from, to: l.to, insert: `${indent}{/* ${l.text.slice(indent.length)} */}` };
  });
  view.dispatch({ changes, userEvent: uncomment ? "delete.uncomment" : "input.comment" });
  return true;
}

/** One `//` per line: removes it when every line has one, otherwise adds it only where missing (never stacks). */
function toggleLineComment(view: EditorView): boolean {
  const { state } = view;
  const token = tokensAt(state, state.selection.main.from).line;
  if (!token) return false;
  const lines = new Map<number, ReturnType<EditorState["doc"]["line"]>>();
  for (const r of state.selection.ranges) {
    const last = r.empty || r.to > state.doc.lineAt(r.to).from ? state.doc.lineAt(r.to).number : state.doc.lineAt(r.to).number - 1;
    for (let n = state.doc.lineAt(r.from).number; n <= Math.max(last, state.doc.lineAt(r.from).number); n++) lines.set(n, state.doc.line(n));
  }
  const all = [...lines.values()].filter((l) => l.text.trim());
  if (!all.length) return false;
  const commented = (text: string) => text.trimStart().startsWith(token);
  const changes: ChangeSpec[] = [];
  if (all.every((l) => commented(l.text))) {
    for (const l of all) {
      const at = l.from + l.text.length - l.text.trimStart().length;
      changes.push({ from: at, to: at + token.length + (l.text[at - l.from + token.length] === " " ? 1 : 0) });
    }
  } else {
    // Align the markers at the shallowest indent, like WebStorm.
    const indent = Math.min(...all.filter((l) => !commented(l.text)).map((l) => l.text.length - l.text.trimStart().length));
    for (const l of all) if (!commented(l.text)) changes.push({ from: l.from + indent, insert: token + " " });
  }
  view.dispatch({ changes, userEvent: "input.comment" });
  return true;
}

/** ⌘/ — line comments, or a single block where the language has no line comment. */
export function toggleComment(view: EditorView): boolean {
  const { state } = view;
  const { from, to } = state.selection.main;
  const t = tokensAt(state, from);
  if (t.block) {
    const inside = enclosingBlock(state, from, to, t.block.open, t.block.close);
    if (inside) {
      unwrapBlock(view, inside, t.block.open, t.block.close);
      return true;
    }
  }
  if (toggleJsx(view)) return true;
  return t.line ? toggleLineComment(view) : toggleBlockComment(view);
}

/** ⌥⌘/ — one block comment around the selection; falls back to line comments where a block would nest. */
export function toggleBlock(view: EditorView): boolean {
  const { state } = view;
  const { from, to } = state.selection.main;
  const t = tokensAt(state, from);
  if (!t.block) return toggleLineComment(view);
  const inside = enclosingBlock(state, from, to, t.block.open, t.block.close);
  if (inside) {
    unwrapBlock(view, inside, t.block.open, t.block.close);
    return true;
  }
  const text = state.sliceDoc(from, to);
  const commentedLines = t.line && state.doc.lineAt(from).text.trimStart().startsWith(t.line);
  if (text.includes(t.block.open) || text.includes(t.block.close) || commentedLines) {
    return toggleLineComment(view);
  }
  if (from === to) return toggleLineComment(view);
  return toggleBlockComment(view);
}

export const commentKeymap: KeyBinding[] = [
  { key: "Mod-/", run: toggleComment, preventDefault: true },
  { key: "Mod-Alt-/", run: toggleBlock, preventDefault: true },
  { key: "Shift-Alt-a", run: toggleBlock, preventDefault: true },
];
