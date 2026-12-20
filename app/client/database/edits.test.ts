import { changes, counted, edited, withBreaks, type Edits } from "./edits.ts";

const equal = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};

Deno.test("an edit that gives the old value back is none", () => {
  let all: Edits = edited({}, "1", "name", "Ana", { value: "Eva" });
  equal(all, { 1: { name: { value: "Eva" } } });
  all = edited(all, "1", "age", null, { value: "" });
  equal(counted(all), "2 changes");
  all = edited(all, "1", "name", "Ana", { value: "Ana" });
  equal(all, { 1: { age: { value: "" } } });
  equal(edited(all, "1", "age", null, { value: null }), {});
  equal(edited(all, "1", "age", null), {});
});

Deno.test("a cut value compares whole, or not at all", () => {
  const cut = { text: "a", size: 9, binary: false };
  equal(edited({}, "1", "x", cut, { value: "a", before: "abc" }), { 1: { x: { value: "a", before: "abc" } } });
  equal(edited({}, "1", "x", cut, { value: "abc", before: "abc" }), {});
  equal(edited({}, "1", "x", cut, { value: null }), { 1: { x: { value: null } } });
});

Deno.test("edits are sent by row", () => {
  const all = edited(edited({}, "1", "a", "x", { value: null }), "2", "b", "y", { value: "z" });
  equal(changes(all), [{ key: "1", cells: [{ column: "a", value: null }] }, { key: "2", cells: [{ column: "b", value: "z" }] }]);
  equal(counted(all), "2 changes in 2 rows");
});

Deno.test("line breaks stay as they were", () => {
  equal([withBreaks("a\nb", "x\r\ny"), withBreaks("a\nb", "x\ny"), withBreaks("a\nb", "x\r\ny\nz")], ["a\r\nb", "a\nb", "a\nb"]);
});
