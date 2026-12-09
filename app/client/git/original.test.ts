import { assertEquals } from "jsr:@std/assert@1";
import { originalText } from "./original";

const hunk = (old_start: number, new_start: number, ...lines: string[]) => ({ key: "", old_start, new_start, lines });

Deno.test("a changed line is swapped back", () => {
  assertEquals(originalText("a\nB\nc\n", [hunk(1, 1, " a", "-b", "+B", " c")]), "a\nb\nc\n");
});

Deno.test("added and removed lines between untouched ones", () => {
  const working = "1\n2\nnew\n4\n5\n6\n7\n";
  assertEquals(
    originalText(working, [hunk(1, 1, " 1", " 2", "+new", " 4"), hunk(6, 6, " 6", "-gone", " 7")]),
    "1\n2\n4\n5\n6\ngone\n7\n",
  );
});

Deno.test("a pure deletion starts after its line", () => {
  assertEquals(originalText("a\nc\n", [hunk(1, 1, " a", "-b", " c")]), "a\nb\nc\n");
  assertEquals(originalText("a\n", [hunk(2, 1, "-b")]), "a\nb\n");
});

Deno.test("a new file has nothing before it", () => {
  assertEquals(originalText("x\ny\n", [hunk(0, 1, "+x", "+y")]), "");
});

Deno.test("no newline at the end of the old file", () => {
  assertEquals(originalText("a\nb\n", [hunk(1, 1, " a", "-b", "\\ No newline at end of file", "+b")]), "a\nb");
});
