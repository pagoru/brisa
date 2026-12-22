import { about, cellText, failure, nextOrder, said } from "./format.ts";

const equal = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};

Deno.test("a value is one line, and shows that it is cut", () => {
  equal(cellText(null), "NULL");
  equal(cellText("a\r\nb\nc"), "a↵b↵c");
  equal(cellText({ text: "0x00", size: 9, binary: true }), "0x00…");
  equal(cellText({ text: "0x00ff", size: 2, binary: true }), "0x00ff");
  equal(cellText({ text: "0x", size: 0, binary: true }), "0x");
});

Deno.test("a header sorts up, down and not at all", () => {
  const up = nextOrder(null, "a");
  const down = nextOrder(up, "a");
  equal([up, down, nextOrder(down, "a")], [{ column: "a", descending: false }, { column: "a", descending: true }, null]);
  equal(nextOrder(down, "b"), { column: "b", descending: false });
});

Deno.test("failures of any shape have a text", () => {
  equal(said(failure("plain")), "plain");
  equal(said(failure({ kind: "lost", message: "gone" })), "gone");
  equal(failure(new Error("x")).kind, "message");
});

Deno.test("estimates are short", () => equal([12, 4200, 2_000_000].map(about), ["~12", "~4k", "~2.0M"]));
