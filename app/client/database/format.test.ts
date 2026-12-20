import type { Connection } from "./api.ts";
import { about, cellText, failure, isShown, nextOrder, said, sorts } from "./format.ts";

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
  equal([nextOrder("", "a"), nextOrder("a", "a"), nextOrder("A DESC", "a")], ["a", "a desc", ""]);
  equal([nextOrder("a desc", "b"), nextOrder("a, b", "a"), nextOrder("rand()", "a")], ["b", "a", "a"]);
  // A name that SQL would read as something else.
  equal([nextOrder("", "order"), nextOrder("`order`", "order"), nextOrder("", "a`b, c")], ["`order`", "`order` desc", "`a``b, c`"]);
  equal(nextOrder(nextOrder("", "a`b, c"), "a`b, c"), "`a``b, c` desc");
});

Deno.test("the header shows what is typed", () => {
  equal(sorts("a, `b c` DESC ,d asc").map((s) => `${s.column} ${s.descending}`), ["a false", "b c true", "d false"]);
  for (const text of ["", "lower(a)", "a, b + 1", "a desc nulls"]) equal(sorts(text), []);
});

Deno.test("the server's own databases are hidden until asked for", () => {
  const shown = (part: object, name: string, system: boolean) => isShown({ database: "", ...part } as Connection, { name, system });
  equal([shown({}, "shop", false), shown({}, "sys", true), shown({ database: "sys" }, "sys", true)], [true, false, true]);
  equal([shown({ shown: ["sys"] }, "sys", true), shown({ hidden: ["shop"] }, "shop", false)], [true, false]);
});

Deno.test("failures of any shape have a text", () => {
  equal(said(failure("plain")), "plain");
  equal(said(failure({ kind: "lost", message: "gone" })), "gone");
  equal(failure(new Error("x")).kind, "message");
});

Deno.test("estimates are short", () => equal([12, 4200, 2_000_000].map(about), ["~12", "~4k", "~2.0M"]));
