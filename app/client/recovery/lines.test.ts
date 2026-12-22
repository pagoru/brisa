import { assertEquals } from "jsr:@std/assert@1";
import { changedLines } from "./lines";

Deno.test("one hunk covers what differs, with lines around it", () => {
  assertEquals(changedLines("1\n2\n3\n4\n5\n6\n7\n8\n9", "1\n2\n3\n4\nfive\n6\n7\n8\n9").hunks, [
    { key: "copy", old_start: 2, new_start: 2, lines: [" 2", " 3", " 4", "-5", "+five", " 6", " 7", " 8"] },
  ]);
});

Deno.test("text added at the end, and nothing changed", () => {
  assertEquals(changedLines("a", "a\nb").hunks[0].lines, [" a", "+b"]);
  assertEquals(changedLines("a\n", "a\n").hunks, []);
});
