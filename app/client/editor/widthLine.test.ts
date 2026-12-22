import { assertEquals } from "jsr:@std/assert@1";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { setWidth, widthField } from "./widthLine";

const shown = (state: EditorState) => state.facet(EditorView.contentAttributes).map((it) => (typeof it === "function" ? undefined : it.style));

Deno.test("the line is after column 80 until the project's width is known", () => {
  const start = EditorState.create({ extensions: widthField });
  assertEquals(shown(start), ["--print-width: 80"]);
  assertEquals(shown(start.update({ effects: setWidth.of(120) }).state), ["--print-width: 120"]);
});

Deno.test("no limit draws no line, and typing keeps the width", () => {
  const none = EditorState.create({ extensions: widthField }).update({ effects: setWidth.of(null) }).state;
  assertEquals(shown(none), [undefined]);
  assertEquals(none.update({ changes: { from: 0, insert: "a" } }).state.field(widthField), null);
});
