import { assertEquals } from "jsr:@std/assert";
import { hunkAt, kindOf, lineDiff, splitLines } from "./lineDiff";

const run = (a: string, b: string) => lineDiff(splitLines(a), splitLines(b)).map((h) => [kindOf(h), h.from, h.to]);

Deno.test("same text has no changes", () => assertEquals(run("a\nb\n", "a\nb\n"), []));
Deno.test("added lines", () => assertEquals(run("a\nc\n", "a\nb\nc\n"), [["added", 1, 2]]));
Deno.test("modified line", () => assertEquals(run("a\nb\nc\n", "a\nX\nc\n"), [["modified", 1, 2]]));
Deno.test("deleted line sits where it was", () => assertEquals(run("a\nb\nc\n", "a\nc\n"), [["deleted", 1, 1]]));
Deno.test("separate hunks", () =>
  assertEquals(run("a\nb\nc\nd\ne\n", "a\nB\nc\nd\ne\nf\n"), [["modified", 1, 2], ["added", 5, 6]]));
Deno.test("new file is all added", () => assertEquals(run("", "a\nb\n"), [["added", 0, 2]]));

Deno.test("each line of a change leads to it, and a removal from both lines around it", () => {
  const hunks = lineDiff(splitLines("a\nb\nc\nd\ne\nf\n"), splitLines("a\nB\nB2\nc\ne\nf\n"));
  const at = (line: number, low = false) => hunks.indexOf(hunkAt(hunks, line, 6, low)!);
  assertEquals([0, 1, 2, 3, 4, 5].map((line) => at(line)), [-1, 0, 0, -1, 1, -1]);
  assertEquals([at(3, true), at(4, true), at(0, true)], [1, 1, -1]);
  // Removed at the very end: there is no line after it.
  const end = lineDiff(["a", "b"], ["a"]);
  assertEquals(hunkAt(end, 0, 1), end[0]);
});
