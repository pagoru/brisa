import { joinedText } from "./queries.ts";
import { arePairs, type Chosen, counted, Field, picked, type Spot, type Step } from "./selection.ts";

const equal = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};
const ids = ["a", "b", "c", "d"];
const field = new Field(ids, 3);
const at = (row: string, column: number): Spot => ({ row, column });
const plain = { extend: false, add: false };
const masks = (chosen: Chosen, on = field) => on.masks(chosen).map((mask) => mask || "-").join(" ");
const steps = (chosen: Chosen, extend: boolean, ...all: Step[]) => all.reduce((now, step) => field.step(now, step, extend), chosen);

Deno.test("a cell, a row and a column are chosen", () => {
  equal(masks(field.click([], "cells", at("b", 1), plain)), "- 010 - -");
  equal(masks(field.click([], "rows", at("b", 0), plain)), "- 111 - -");
  equal(masks(field.click([], "columns", at("a", 2), plain)), "001 001 001 001");
  equal(masks(field.all()), "111 111 111 111");
});

Deno.test("shift makes a rectangle from where the last one started", () => {
  const start = field.click([], "cells", at("c", 1), plain);
  equal(masks(field.click(start, "cells", at("a", 2), { extend: true, add: false })), "011 011 011 -");
  equal(masks(field.click(field.click([], "rows", at("d", 0), plain), "rows", at("c", 0), { extend: true, add: false })), "- - 111 111");
});

Deno.test("ctrl adds, and takes out what was chosen", () => {
  const add = { extend: false, add: true };
  let chosen = field.click(field.click([], "cells", at("a", 0), plain), "columns", at("a", 2), add);
  equal(masks(chosen), "101 001 001 001");
  chosen = field.click(chosen, "cells", at("b", 2), add);
  equal(masks(chosen), "101 - 001 001");
  equal(masks(field.click(chosen, "cells", at("b", 2), add)), "101 001 001 001");
});

Deno.test("keys grow the edge they started with, and shrink it on the way back", () => {
  const row = field.click([], "rows", at("b", 0), plain);
  equal(masks(steps(row, true, "down")), "- 111 111 -");
  equal(masks(steps(row, true, "down", "down", "up")), "- 111 111 -");
  equal(masks(steps(row, true, "down", "up", "up")), "111 111 - -");
  equal(masks(steps(field.click([], "columns", at("a", 1), plain), true, "left")), "110 110 110 110");
  equal(masks(steps(field.click([], "cells", at("b", 1), plain), true, "down", "right")), "- 011 011 -");
  equal(masks(steps(row, true, "last", "down")), "- 111 111 111");
});

Deno.test("keys move the cursor, and stay inside", () => {
  equal(masks(steps([], false, "down")), "100 - - -");
  equal(masks(steps(field.click([], "cells", at("a", 0), plain), false, "down", "right", "right", "right")), "- 001 - -");
  equal(masks(steps(field.click([], "rows", at("b", 0), plain), false, "down")), "- - 111 -");
  equal(masks(steps(field.click([], "rows", at("b", 0), plain), false, "right")), "- 100 - -");
  equal(masks(steps(field.click([], "columns", at("a", 1), plain), false, "down")), "010 - - -");
});

Deno.test("rows that were read again stay chosen, and those that are gone do not", () => {
  const chosen = field.click([], "cells", at("b", 1), plain);
  equal(masks(chosen, new Field(["x", "a", "b"], 3)), "- - 010");
  equal(masks(chosen, new Field(["a", "c"], 3)), "- -");
  equal(masks(chosen, new Field(["b"], 1)), "-");
});

Deno.test("what is chosen has a count", () => {
  const all = (chosen: Chosen) => counted(picked(field.masks(chosen)), 3);
  equal([all(field.all()), all(field.click([], "cells", at("b", 1), plain)), all(field.click([], "columns", at("a", 1), plain))], ["4 rows", "1 cell", "4 cells"]);
  equal(picked(["", "101"]), [{ row: 1, columns: [0, 2] }]);
});

Deno.test("two whole columns are pairs, and loose cells are not", () => {
  const are = (...all: string[]) => arePairs(picked(all));
  equal([are("101", "101"), are("", "110", "", "110"), are("011")], [true, true, true]);
  equal([are("111"), are("100", "100"), are("110", "011"), are("110", "100"), are("", "")], [false, false, false, false, false]);
});

Deno.test("a query goes after the others", () => {
  equal(joinedText("select 1  \n", { end: 8, from: 8, text: "\n\n\nselect 2;\n" }), { text: "select 1;\n\n\nselect 2;\n", at: 12 });
  equal(joinedText("", { end: null, from: 0, text: "select 2;\n" }), { text: "select 2;\n", at: 0 });
});
