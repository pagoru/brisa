import { joinedText } from "./queries.ts";
import { rowsTo } from "./selection.ts";

const equal = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};
const ids = ["a", "b", "c", "d"];
const pick = (chosen: string[], anchor: string | undefined, one: string, range = false, add = false) => [...rowsTo(ids, new Set(chosen), anchor, one, { range, add })].join("");

Deno.test("rows are chosen one by one, by range and in addition", () => {
  equal([pick(["a"], "a", "c"), pick(["c"], "c", "c")], ["c", "c"]);
  equal([pick(["a"], "a", "c", false, true), pick(["a", "c"], "c", "c", false, true)], ["ac", "a"]);
  equal([pick(["c"], "c", "a", true), pick(["a"], "gone", "b", true), pick(["a"], "c", "d", true, true)], ["abc", "b", "acd"]);
});

Deno.test("a query goes after the others", () => {
  equal(joinedText("select 1  \n", { end: 8, from: 8, text: "\n\n\nselect 2;\n" }), { text: "select 1;\n\n\nselect 2;\n", at: 12 });
  equal(joinedText("", { end: null, from: 0, text: "select 2;\n" }), { text: "select 2;\n", at: 0 });
});
