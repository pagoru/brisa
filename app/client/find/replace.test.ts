import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import type { Match } from "../backend";
import { amount, keyOf, moved, replaced, sameMatches, startAfter } from "./replace.ts";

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

Deno.test("what is left out is known again after the others changed", () => {
  const found = [at(1, 0, "a", "aa"), at(1, 2, "a", "aa"), at(2, 2, "a", "aa")];
  assertEquals(moved(found[1], [found[0]]).column, 3);
  assertEquals(moved(found[2], [found[0], found[1]]).column, 2);
  // Another replacement text does not make it another match.
  assertEquals(keyOf(found[0]), keyOf(at(1, 0, "a", "b")));
  assertEquals(keyOf(found[0]) === keyOf(at(1, 0, "A", "aa")), false);
});

Deno.test("the next matches start after the last one, replaced or not", () => {
  const found = [at(1, 0, "a", "aaa"), at(1, 2, "a", "aaa")];
  assertEquals(startAfter(found, found), { path: "a.ts", line: 1, column: 7 });
  assertEquals(startAfter(found, [found[0]]), { path: "a.ts", line: 1, column: 5 });
});
