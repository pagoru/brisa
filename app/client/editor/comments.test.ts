import { assertEquals } from "jsr:@std/assert@1";
import { javascript } from "@codemirror/lang-javascript";
import { EditorSelection, EditorState } from "@codemirror/state";
import { toggleBlock, toggleComment } from "./comments";

function run(doc: string, from: number, to: number, cmd: typeof toggleComment) {
  let state = EditorState.create({ doc, selection: EditorSelection.single(from, to), extensions: [javascript({ typescript: true, jsx: true })] });
  cmd({ get state() { return state; }, dispatch: (t: any) => (state = state.update(t).state) } as any);
  return state.doc.toString();
}

Deno.test("line toggle adds one // and removes it", () => {
  const on = run("a\nb", 0, 3, toggleComment);
  assertEquals(on, "// a\n// b");
  assertEquals(run(on, 0, on.length, toggleComment), "a\nb");
});

Deno.test("inside a block comment, toggling removes the block instead of nesting", () => {
  assertEquals(run("/* a\nb */\nc", 5, 5, toggleComment), "a\nb\nc");
});

Deno.test("block toggle falls back to lines when the selection has a comment", () => {
  assertEquals(run("// a\nb", 0, 6, toggleBlock), "// a\n// b");
});

Deno.test("block toggle wraps once and unwraps", () => {
  const on = run("const a = 1", 6, 7, toggleBlock);
  assertEquals(on, "const /* a */ = 1");
  assertEquals(run(on, 9, 9, toggleBlock), "const a = 1");
});

Deno.test("JSX children use {/* */}", () => {
  const on = run("const x = (\n  <div>\n    <b />\n  </div>\n);", 22, 22, toggleComment);
  assertEquals(on.includes("{/* <b /> */}"), true);
});
