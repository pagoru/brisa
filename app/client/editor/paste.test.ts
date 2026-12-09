import { assertEquals } from "jsr:@std/assert@1";
import { EditorSelection, EditorState } from "@codemirror/state";

// Regression: changeByRange needs real SelectionRange objects (plain ones crashed with "e.map is not a function").
Deno.test("changeByRange accepts the cursor the paste handler returns", () => {
  const state = EditorState.create({ doc: "  x", selection: { anchor: 2 } });
  const spec = state.changeByRange((r) => ({ changes: { from: r.from, to: r.to, insert: "a\nb" }, range: EditorSelection.cursor(r.from + 3) }));
  assertEquals(state.update(spec).state.doc.toString(), "  a\nbx");
});
