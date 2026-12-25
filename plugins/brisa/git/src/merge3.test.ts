import { assertEquals } from "jsr:@std/assert";
import { merge3, prepare } from "./merge3";

const run = (base: string, left: string, right: string) =>
  merge3(base.split(""), left.split(""), right.split("")).map((r) => [r.source, r.tone, r.base, r.left, r.right].map((x) => typeof x === "string" ? x : `${x.from}-${x.to}`).join(" "));

Deno.test("no changes", () => assertEquals(run("abc", "abc", "abc"), []));
Deno.test("each side changes its own lines", () =>
  assertEquals(run("abcde", "aXcde", "abcdY"), ["left modified 1-2 1-2 1-2", "right modified 4-5 4-5 4-5"]));
Deno.test("both change one line", () => assertEquals(run("abc", "aXc", "aYYc"), ["conflict conflict 1-2 1-2 1-3"]));
Deno.test("both make the same change", () => assertEquals(run("abc", "aXc", "aXc"), ["same modified 1-2 1-2 1-2"]));
Deno.test("changes that touch are one conflict", () => assertEquals(run("abcd", "aXcd", "abYd"), ["conflict conflict 1-3 1-3 1-3"]));
Deno.test("added and deleted lines shift what follows", () =>
  assertEquals(run("abcdef", "aNbcdef", "abcf"), ["left added 1-1 1-2 1-1", "right deleted 3-5 4-6 3-3"]));
Deno.test("deleted against changed", () => assertEquals(run("abc", "ac", "aXc"), ["conflict conflict 1-2 1-1 1-2"]));

Deno.test("without an ancestor every difference is a conflict", () => {
  const { base, left, right } = prepare({ base: null, ours: "a\nb\nc\n", theirs: "a\nX\nc\nd\n" });
  assertEquals(base, "a\nc\n");
  const split = (text: string) => text.split("\n");
  assertEquals(merge3(split(base), split(left), split(right), false).map((r) => r.source), ["conflict", "conflict"]);
});
Deno.test("keeps line endings and the end of the file", () => {
  const crlf = prepare({ base: "a\r\nb\r\n", ours: "a\r\nX\r\n", theirs: "a\r\nb\r\n" });
  assertEquals([crlf.left, crlf.restore("a\nX\n")], ["a\nX\n", "a\r\nX\r\n"]);
  const restored = (ours: string) => prepare({ base: null, ours, theirs: "" }).restore("a\nb\nc\n");
  assertEquals([restored("a\r\nb\nc\n"), restored("a\nb\r\nc\r\n"), restored("a")], ["a\nb\nc\n", "a\r\nb\r\nc\r\n", "a\nb\nc"]);
  const bare = prepare({ base: "a", ours: "b", theirs: "c" });
  assertEquals([bare.left, bare.restore("b\n")], ["b\n", "b"]);
  assertEquals(prepare({ base: "a", ours: "a\n", theirs: "a" }).restore("a\n"), "a\n");
  assertEquals(prepare({ base: "a\n", ours: "a\n", theirs: "a" }).restore("a\n"), "a");
});
