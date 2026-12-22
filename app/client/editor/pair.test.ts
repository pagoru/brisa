import { assertEquals } from "jsr:@std/assert@1";
import { EditorState, Transaction, type TransactionSpec } from "@codemirror/state";
import { relay } from "./pair";

const doc = (text: string) => EditorState.create({ doc: text });
/** Makes the change in one pane and returns what the other pane does. */
const send = (left: EditorState, right: EditorState, ...specs: TransactionSpec[]) => {
  const trs: Transaction[] = [];
  let state = left;
  for (const spec of specs) {
    const tr = state.update(spec);
    trs.push(tr);
    state = tr.state;
  }
  const out = relay(trs, left, state, right);
  return { left: state, tr: out && right.update(out) };
};

Deno.test("an edit in one pane is made in the other, whose caret stays with its text", () => {
  const right = EditorState.create({ doc: "one\ntwo", selection: { anchor: 4 } });
  const { left, tr } = send(doc("one\ntwo"), right, { changes: { from: 0, insert: "// " } });
  assertEquals(tr!.state.doc.toString(), left.doc.toString());
  assertEquals(tr!.state.selection.main.head, 7);
});

Deno.test("several edits at once arrive as one", () => {
  const { left, tr } = send(doc("abc"), doc("abc"), { changes: { from: 0, insert: "x" } }, { changes: { from: 4, insert: "y" } });
  assertEquals([left.doc.toString(), tr!.state.doc.toString()], ["xabcy", "xabcy"]);
});

Deno.test("a change from the other pane does not go back", () => {
  const { left, tr } = send(doc("a"), doc("a"), { changes: { from: 1, insert: "b" } });
  assertEquals(relay([tr!], tr!.startState, tr!.state, left), undefined);
});

Deno.test("a reload from disk is not an edit in the other pane either", () => {
  const { tr } = send(doc("a"), doc("a"), { changes: { from: 0, to: 1, insert: "b" }, annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)] });
  assertEquals([tr!.annotation(Transaction.remote), tr!.annotation(Transaction.addToHistory)], [true, false]);
  assertEquals(send(doc("a"), doc("a"), { changes: { from: 0, insert: "b" } }).tr!.annotation(Transaction.remote), undefined);
});

Deno.test("moving the caret tells the other pane nothing, and panes that differ end up the same", () => {
  assertEquals(send(doc("a"), doc("a"), { selection: { anchor: 1 } }).tr, undefined);
  assertEquals(send(doc("a"), doc("zzz"), { changes: { from: 1, insert: "b" } }).tr!.state.doc.toString(), "ab");
});
