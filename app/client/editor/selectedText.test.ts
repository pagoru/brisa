import { EditorSelection, EditorState } from "@codemirror/state";
import { selectedText } from "./selectedText.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

const marks = (state: EditorState) => {
  const found: [number, number][] = [];
  state.field(selectedText).between(0, state.doc.length, (from, to) => void found.push([from, to]));
  return found;
};

Deno.test("selected text is marked, every range, and a caret alone is not", () => {
  let state = EditorState.create({ doc: "# Title\n\ntext `code`", extensions: [selectedText, EditorState.allowMultipleSelections.of(true)] });
  equal(marks(state), []);
  state = state.update({ selection: EditorSelection.single(2, 7) }).state;
  equal(marks(state), [[2, 7]]);
  state = state.update({ selection: EditorSelection.create([EditorSelection.range(0, 3), EditorSelection.range(15, 19)]) }).state;
  equal(marks(state), [[0, 3], [15, 19]]);
  state = state.update({ selection: EditorSelection.cursor(4) }).state;
  equal(marks(state), []);
});
