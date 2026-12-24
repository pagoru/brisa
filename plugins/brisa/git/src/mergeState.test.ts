import { history, undo, redo } from "@codemirror/commands";
import { EditorState, Text, type TransactionSpec } from "@codemirror/state";
import { assertEquals } from "jsr:@std/assert";
import { merge3 } from "./merge3";
import { acceptAll, decide, marks, type Op, plain, setMarks, settled, start, undoMarks } from "./mergeState";

const text = (letters: string) => letters.split("").map((l) => `${l}\n`).join("");

function open(base: string, left: string, right: string) {
  const lines = [base, left, right].map((t) => text(t).split("\n"));
  const regions = merge3(lines[0], lines[1], lines[2]);
  let state = EditorState.create({ doc: text(base), extensions: [marks, undoMarks, history()] });
  state = state.update({ effects: setMarks.of(start(regions, state.doc, "base")) }).state;
  // A state of its own, as the view has: the first marks are not a step to undo.
  const first = state.field(marks);
  state = EditorState.create({ doc: text(base), extensions: [marks.init(() => first), undoMarks, history()] });
  const sides = { left: Text.of(lines[1]), right: Text.of(lines[2]) };
  const run = (spec: TransactionSpec) => (state = state.update(spec).state);
  const target = { get state() { return state; }, dispatch: (tr: { state: EditorState }) => void (state = tr.state) };
  return {
    text: () => state.doc.toString().replaceAll("\n", ""),
    left: () => state.field(marks).filter((m) => !settled(m)).length,
    ranges: () => state.field(marks).map((m) => state.sliceDoc(m.from, m.to).replaceAll("\n", "")),
    decide: (...ops: Op[]) => run(decide(state, sides, ops)),
    plain: (...which: ("left" | "right")[]) => run(decide(state, sides, plain(state.field(marks), which))),
    accept: (side: "left" | "right") => run(acceptAll(state, sides, side)),
    type: (from: number, insert: string) => run({ changes: { from, insert } }),
    undo: () => undo(target as never),
    redo: () => redo(target as never),
  };
}
const op = (index: number, side: Op["side"], action: Op["action"] = "applied"): Op => ({ index, side, action });

Deno.test("applies what does not collide, from one side or both", () => {
  const one = open("abcdefg", "aXcdefg", "abcdeYg");
  one.plain("left");
  assertEquals([one.text(), one.left()], ["aXcdefg", 1]);
  one.plain("left", "right");
  assertEquals([one.text(), one.left()], ["aXcdeYg", 0]);
});
Deno.test("a conflict takes both sides, one below the other", () => {
  const it = open("abc", "aXc", "aYZc");
  it.plain("left", "right");
  assertEquals([it.text(), it.left()], ["abc", 1]);
  it.decide(op(0, "right"));
  assertEquals([it.text(), it.left()], ["aYZc", 1]);
  it.decide(op(0, "left"));
  assertEquals([it.text(), it.left(), it.ranges()], ["aYZXc", 0, ["YZX"]]);
});
Deno.test("ignoring both sides keeps the result", () => {
  const it = open("abc", "aXc", "aYc");
  it.decide(op(0, "left", "ignored"), op(0, "right", "ignored"));
  assertEquals([it.text(), it.left()], ["abc", 0]);
});
Deno.test("the same change on both sides is applied once", () => {
  const it = open("abc", "aXc", "aXc");
  it.decide(op(0, "right"));
  assertEquals([it.text(), it.left()], ["aXc", 0]);
});
Deno.test("undo and redo move the text and the decisions together", () => {
  const it = open("abcde", "aXcde", "abcYYe");
  it.decide(op(0, "left"));
  it.decide(op(1, "right"));
  assertEquals([it.text(), it.left()], ["aXcYYe", 0]);
  it.undo();
  assertEquals([it.text(), it.left(), it.ranges()], ["aXcde", 1, ["X", "d"]]);
  it.undo();
  assertEquals([it.text(), it.left(), it.ranges()], ["abcde", 2, ["b", "d"]]);
  it.redo();
  assertEquals([it.text(), it.left()], ["aXcde", 1]);
});
Deno.test("typing moves the changes after it", () => {
  const it = open("abcde", "abcXe", "abcde");
  it.type(0, "new\n");
  it.decide(op(0, "left"));
  assertEquals([it.text(), it.ranges()], ["newabcXe", ["X"]]);
});
Deno.test("changes at the end of the file", () => {
  const it = open("ab", "abX", "ab");
  it.decide(op(0, "left"));
  assertEquals(it.text(), "abX");
});
Deno.test("accepting a side settles everything, and can be undone", () => {
  const it = open("abcde", "aXcde", "aYcZe");
  it.accept("right");
  assertEquals([it.text(), it.left(), it.ranges()], ["aYcZe", 0, ["Y", "Z"]]);
  it.undo();
  assertEquals([it.text(), it.left()], ["abcde", 2]);
});
