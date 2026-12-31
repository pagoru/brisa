import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import type { Match } from "../backend";
import { amount, replaced, sameMatches } from "./replace.ts";

const at = (line: number, column: number, from: string, to: string, path = "a.ts"): Match =>
  ({ path, line, column, length: from.length, before: "", found: from, after: "", swap: { from, to } });

Deno.test("replaces the chosen matches and keeps the line endings", () => {
  const text = "one two one\r\ntwo\nñ😀 one";
  assertEquals(replaced(text, [at(1, 0, "one", "1"), at(3, 4, "one", "three"), at(1, 8, "one", "")]), "1 two \r\ntwo\nñ😀 three");
  assertEquals(replaced(text, []), text);
  assertEquals(replaced("aaaa", [at(1, 2, "aa", "b"), at(1, 0, "aa", "bbb")]), "bbbb");
});

Deno.test("a file that is not as it was found is left alone", () => {
  for (const wrong of [at(1, 1, "one", "1"), at(9, 0, "one", "1")]) assertThrows(() => replaced("one\ntwo", [wrong]), Error, "changed");
  assertThrows(() => replaced("aaa", [at(1, 0, "aa", "b"), at(1, 1, "aa", "b")]), Error, "changed");
});

Deno.test("tells how much it is, and whether a second search found the same", () => {
  const found = [at(1, 0, "a", "b"), at(2, 0, "a", "b"), at(1, 0, "a", "b", "b.ts")];
  assertEquals([amount(found), amount(found.slice(0, 1))], ["3 matches in 2 files", "1 match in 1 file"]);
  assertEquals([sameMatches(found, structuredClone(found)), sameMatches(found, found.slice(1))], [true, false]);
});
