import type { Connection } from "./api.ts";
import { about, cellText, failure, isShown, orderBy, said, sorts, sum } from "./format.ts";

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

Deno.test("an order names its column as SQL needs it", () => {
  equal([orderBy("a", false), orderBy("a", true), orderBy("order", true), orderBy("a`b, c", false)], ["a", "a desc", "`order` desc", "`a``b, c`"]);
  equal(sorts(orderBy("a`b, c", true)), [{ column: "a`b, c", descending: true }]);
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

Deno.test("numbers add up exactly, and the rest is ignored", () => {
  equal(sum(["0.1", "0.2", null, "", " ", "text", "12 a", "2026-01-02", { text: "5", size: 9, binary: false }]), "0.3");
  equal([sum(["10.50", "-20", "+3"]), sum(["-0.05", "0.01"]), sum(["1.5", "-1.5"])], ["-6.50", "-0.04", "0.0"]);
  equal(sum(["18446744073709551615", "1"]), "18446744073709551616");
  equal(sum(["1e3", "0.5"]), "1000.5");
  equal([sum([]), sum(["7", null])], [undefined, undefined]);
});
