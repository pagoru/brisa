import { EditorState, type TransactionSpec } from "@codemirror/state";
import { acceptGhost, dismissGhost, gap, ghostField, showGhost, worthShowing } from "./ghost.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};
const at = (doc: string, anchor = doc.length) => EditorState.create({ doc, selection: { anchor }, extensions: ghostField });
const shown = (doc: string, text: string) => at(doc).update({ effects: showGhost.of({ pos: doc.length, text }) }).state;
const after = (state: EditorState, change: TransactionSpec) => state.update(change).state.field(ghostField);
const run = (command: typeof acceptGhost, state: EditorState) => {
  let next = state;
  const done = command({ state, dispatch: (tr: any) => (next = tr.state) } as any);
  return { done, next };
};

Deno.test("typing what the ghost says keeps the rest, anything else ends it", () => {
  const state = shown("let a", " = 1;");
  equal(after(state, { changes: { from: 5, insert: " =" } }), { pos: 7, text: " 1;" });
  equal(after(state, { changes: { from: 5, insert: "b" } }), null);
  equal(after(state, { changes: { from: 0, insert: " " } }), null);
  equal(after(state, { changes: { from: 4, to: 5 } }), null);
  equal(after(state, { selection: { anchor: 0 } }), null);
  equal(after(state, {}), { pos: 5, text: " = 1;" });
});

Deno.test("accepting puts it in the text, and without a ghost the key is free", () => {
  const { done, next } = run(acceptGhost, shown("let a", " = 1;"));
  equal([done, next.doc.toString(), next.selection.main.head, next.field(ghostField)], [true, "let a = 1;", 10, null]);
  equal(run(acceptGhost, at("let a")).done, false);
  equal(run(dismissGhost, at("let a")).done, false);
  equal(run(dismissGhost, shown("let a", "b")).next.field(ghostField), null);
});

Deno.test("asks only where the text can go on", () => {
  equal(gap(at("foo()", 4)), { prefix: "foo(", suffix: ")" });
  equal(gap(at("foo bar", 3)), undefined);
  equal(gap(at("  \n", 1)), undefined);
  equal(gap(EditorState.create({ doc: "foo", selection: { anchor: 0, head: 3 } })), undefined);
  equal(gap(EditorState.create({ doc: "foo", selection: { anchor: 3 }, extensions: EditorState.readOnly.of(true) })), undefined);
});

Deno.test("an answer does not repeat what follows the cursor", () => {
  equal(worthShowing("a, b);\n", { prefix: "", suffix: ");\nnext" }), "a, b");
  equal(worthShowing("  \n", { prefix: "", suffix: "" }), "");
  equal(worthShowing(")", { prefix: "", suffix: ")" }), "");
  equal(worthShowing("\n  return 1;", { prefix: "", suffix: "\n}" }), "\n  return 1;");
});

Deno.test("an answer that turns into chat is cut at its Markdown fence", () => {
  const code = { prefix: "total", suffix: "" };
  equal(worthShowing(" += x;\n}\n```\nThis adds them.", code), " += x;\n}");
  equal(worthShowing("```ts\nlet a;\n```", code), "");
  equal(worthShowing("```ts\nlet a;\n```", { prefix: "# Use\n```sh\nls\n```\n", suffix: "" }), "```ts\nlet a;\n```");
});
