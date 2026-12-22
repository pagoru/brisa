import { strictEqual as equal } from "node:assert";
import { Text } from "@codemirror/state";
import { placeOf } from "./gotoLine";

const doc = Text.of(Array.from({ length: 200 }, () => "abcdef"));
/** The place as `line:column`, from line 100. */
const go = (input: string) => {
  const at = placeOf(input, doc, 100);
  if (at === null) return null;
  const line = doc.lineAt(at);
  return `${line.number}:${at - line.from + 1}`;
};

Deno.test("a line, with or without a column that counts from 1", () => {
  equal(go("12"), "12:1");
  equal(go(" 12:5 "), "12:5");
  equal(go(":3"), "100:3");
});
Deno.test("relative lines and percentages", () => {
  equal(go("+3"), "103:1");
  equal(go("-3:2"), "97:2");
  equal(go("50%"), "100:1");
  equal(go("+10%"), "120:1");
});
Deno.test("too far stops at the end", () => {
  equal(go("0"), "1:1");
  equal(go("999:99"), "200:7");
  equal(go("-500"), "1:1");
});
Deno.test("anything else is not a place", () => {
  for (const input of ["", "abc", "+", "%", ":", "1:2:3", "+:4", "%:4"]) equal(go(input), null, input);
});
