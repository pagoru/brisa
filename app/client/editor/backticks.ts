/** Typing `${` inside a "..." or '...' string turns it into a template string, like WebStorm. */
import { isolateHistory } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";

export const backticks = EditorView.inputHandler.of((view, from, to, text) => {
  const { state } = view;
  if (text !== "{" || from !== to || state.selection.ranges.length > 1 || view.composing) return false;
  if (state.sliceDoc(from - 1, from) !== "$" || state.sliceDoc(from - 2, from - 1) === "\\") return false;

  const node = syntaxTree(state).resolveInner(from, -1);
  const value = state.sliceDoc(node.from, node.to);
  const quote = value[0];
  const closed = value.length > 1 && value.endsWith(quote) && from < node.to;
  const attribute = node.name === "JSXAttributeValue";
  if ((node.name !== "String" && !attribute) || (quote !== '"' && quote !== "'") || !closed) return false;

  // Places where JavaScript or TypeScript only accept plain quotes.
  const parent = node.parent?.name ?? "";
  if (["ImportDeclaration", "ExportDeclaration", "LiteralType"].includes(parent)) return false;
  if (parent === "Property" && node.parent!.from === node.from) return false;

  view.dispatch({ changes: { from, insert: "{}" }, selection: { anchor: from + 1 }, userEvent: "input.type" });
  // A separate undo step, so ⌘Z brings the quotes back and keeps what was typed.
  const end = node.to + 2;
  const escaped = [...view.state.sliceDoc(node.from + 1, end - 1).matchAll(/(?<!\\)`/g)]
    .map((m) => ({ from: node.from + 1 + m.index, insert: "\\" }));
  view.dispatch({
    changes: [
      { from: node.from, to: node.from + 1, insert: attribute ? "{`" : "`" },
      ...escaped,
      { from: end - 1, to: end, insert: attribute ? "`}" : "`" },
    ],
    annotations: isolateHistory.of("full"),
    userEvent: "input.type",
  });
  return true;
});
