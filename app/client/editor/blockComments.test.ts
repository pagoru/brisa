import { EditorState } from "@codemirror/state";
import { blockCommentEnter } from "./blockComments";

/** `|` marks the caret. */
const enter = (source: string) => {
  const pos = source.indexOf("|");
  const state = EditorState.create({ doc: source.replace("|", ""), selection: { anchor: pos } });
  const spec = blockCommentEnter(state);
  if (!spec) return null;
  const next = state.update(spec).state;
  const head = next.selection.main.head;
  const text = next.doc.toString();
  return text.slice(0, head) + "|" + text.slice(head);
};
const same = (a: unknown, b: unknown) => {
  if (a !== b) throw new Error(`${JSON.stringify(a)}\nis not\n${JSON.stringify(b)}`);
};

Deno.test("/** closes the comment", () => {
  same(enter("/**|"), "/**\n * |\n */");
  same(enter("  /*|"), "  /*\n   * |\n   */");
  same(enter("  /** |"), "  /** \n   * |\n   */");
});

Deno.test("an already closed comment is not closed twice", () => {
  same(enter("/**|\n */"), "/**\n * |\n */");
});

Deno.test("Enter inside a comment continues the asterisk", () => {
  same(enter("/**\n * text|\n */"), "/**\n * text\n * |\n */");
  same(enter("  /*\n   * a|b\n   */"), "  /*\n   * a\n   * |b\n   */");
});

Deno.test("outside a comment it does nothing", () => {
  same(enter("const a = 1 *|"), null);
  same(enter("/* x */\n * b|"), null);
  same(enter("/** x */|"), null);
});
