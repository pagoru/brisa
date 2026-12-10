import { assertEquals } from "jsr:@std/assert";
import { kindOf, lineDiff, splitLines } from "./lineDiff";

const run = (a: string, b: string) => lineDiff(splitLines(a), splitLines(b)).map((h) => [kindOf(h), h.from, h.to]);

Deno.test("same text has no changes", () => assertEquals(run("a\nb\n", "a\nb\n"), []));
Deno.test("added lines", () => assertEquals(run("a\nc\n", "a\nb\nc\n"), [["added", 1, 2]]));
Deno.test("modified line", () => assertEquals(run("a\nb\nc\n", "a\nX\nc\n"), [["modified", 1, 2]]));
Deno.test("deleted line sits where it was", () => assertEquals(run("a\nb\nc\n", "a\nc\n"), [["deleted", 1, 1]]));
Deno.test("separate hunks", () =>
  assertEquals(run("a\nb\nc\nd\ne\n", "a\nB\nc\nd\ne\nf\n"), [["modified", 1, 2], ["added", 5, 6]]));
Deno.test("new file is all added", () => assertEquals(run("", "a\nb\n"), [["added", 0, 2]]));
