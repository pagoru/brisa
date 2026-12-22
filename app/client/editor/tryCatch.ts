/** Quick fix of a `try` without `catch`. */
import { ensureSyntaxTree, indentUnit } from "@codemirror/language";
import type { EditorState, TransactionSpec } from "@codemirror/state";

/**
 * Adds a `catch` after the block of the `try` at `from`. It throws the error again, so the code still does the
 * same; that line is selected, to type the real handling over it.
 */
export function addCatch(state: EditorState, from: number): TransactionSpec | null {
  const tree = ensureSyntaxTree(state, state.doc.length, 200);
  let node = tree?.resolveInner(from, 1) ?? null;
  while (node && node.name !== "TryStatement") node = node.parent;
  const block = node?.from === from ? node.getChild("Block") : null;
  if (!block) return null;
  const indent = /^\s*/.exec(state.doc.lineAt(from).text)![0];
  const head = ` catch (error) {\n${indent}${state.facet(indentUnit)}`;
  const body = "throw error;";
  const start = block.to + head.length;
  return {
    changes: { from: block.to, insert: state.toText(`${head}${body}\n${indent}}`) },
    selection: { anchor: start, head: start + body.length },
    scrollIntoView: true,
    userEvent: "input.complete",
  };
}
