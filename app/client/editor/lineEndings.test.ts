import { assertEquals } from "jsr:@std/assert@1";
import { Compartment, EditorState } from "@codemirror/state";
import { lineEndings } from "./lineEndings";

const FILES = ["", "one", "a\nb\n", "a\r\nb\r\n", "a\rb\r", "a\rb\nc\n", "a\r\nb\nc\r\n", "a\r\nb\rc\r\n", "\r", "\r\n"];

Deno.test("a file that is only opened stays as it is", () => {
  for (const doc of FILES) assertEquals(EditorState.create({ doc, extensions: lineEndings(doc) }).sliceDoc(), doc);
});

Deno.test("the endings follow a file that another program changed", () => {
  const endings = new Compartment();
  for (const before of FILES) {
    for (const after of FILES) {
      let state = EditorState.create({ doc: before, extensions: endings.of(lineEndings(before)) });
      state = state.update({ effects: endings.reconfigure(lineEndings(after)) }).state;
      state = state.update({ changes: { from: 0, to: state.doc.length, insert: state.toText(after) } }).state;
      assertEquals(state.sliceDoc(), after);
    }
  }
});
