import { assertEquals } from "jsr:@std/assert@1";
import { guideRun, moveBlock, reindent } from "./indent";

Deno.test("paste keeps relative indentation at the target indent", () => {
  assertEquals(reindent("if (a) {\n      b();\n    }", "  ", "  ", "  ", 2), "if (a) {\n    b();\n  }");
});

Deno.test("paste into a blank indented line", () => {
  assertEquals(reindent("<div>\n    <b/>\n  </div>", "    ", "    ", "  ", 2), "<div>\n      <b/>\n    </div>");
});

Deno.test("whole indented lines are rebased", () => {
  assertEquals(reindent("      a\n        b", "", "", "  ", 2), "a\n  b");
});

Deno.test("move block down swaps with next sibling, closer included", () => {
  const lines = ["a() {", "  x", "}", "b() {", "  y", "}"];
  const m = moveBlock(lines, 0, 1, 2)!;
  assertEquals(m.text, ["b() {", "  y", "}", "a() {", "  x", "}"]);
  assertEquals(m.start, 3);
});

Deno.test("move block up and stop at the parent edge", () => {
  const lines = ["f {", "  a", "  b", "}"];
  assertEquals(moveBlock(lines, 2, -1, 2)!.text, ["  b", "  a"]);
  assertEquals(moveBlock(lines, 1, -1, 2), undefined);
});

Deno.test("guide run covers the deeper lines around a line", () => {
  assertEquals(guideRun(["a", "  b", "", "  c", "d"], 1, 0, 2), [1, 3]);
});

Deno.test("trailing newline indents the text that follows the caret", () => {
  assertEquals(reindent("a\nb\n", "", "  ", "  ", 2, "  x"), "  a\n  b\n  ");
  assertEquals(reindent("a\nb\n", "  ", "  ", "  ", 2, ""), "a\n  b\n");
});

Deno.test("mid-line paste does not shift the first line", () => {
  assertEquals(reindent("foo(\n    a,\n  )", "  x = ", "  ", "  ", 2), "foo(\n    a,\n  )");
});

Deno.test("tabs are used when the file indents with tabs", () => {
  assertEquals(reindent("a {\n\tb\n}", "\t", "\t", "\t", 4), "a {\n\t\tb\n\t}");
});

Deno.test("CRLF and all-blank text do not throw", () => {
  assertEquals(reindent("a\r\n  b", "", "", "  ", 2), "a\nb");
  assertEquals(reindent("\n\n", "", "", "  ", 2), "\n\n");
});
