import { assertEquals } from "jsr:@std/assert@1";
import { paint, sparse } from "./diffLines";

const hunk = (old_start: number, new_start: number, ...lines: string[]) => ({ key: "", old_start, new_start, lines });

Deno.test("text is cut into lines, and later marks go inside earlier ones", () => {
  assertEquals(paint("let a\nb", [{ from: 0, to: 3, className: "word" }, { from: 4, to: 7, className: "both" }, { from: 6, to: 7, className: "name" }]), [
    [{ text: "let", className: "word" }, { text: " ", className: "" }, { text: "a", className: "both" }],
    [{ text: "b", className: "both name" }],
  ]);
});

Deno.test("a mark on its own takes the colors under it away", () => {
  assertEquals(paint("<b>", [{ from: 0, to: 3, className: "string" }, { from: 0, to: 3, className: "", alone: true }, { from: 1, to: 2, className: "tag" }]), [
    [{ text: "<", className: "" }, { text: "b", className: "tag" }, { text: ">", className: "" }],
  ]);
});

Deno.test("without the file, each line of a hunk is at its number", () => {
  const hunks = [hunk(2, 2, " b", "-c", "+C", "+D"), hunk(6, 7, " f")];
  assertEquals(sparse(hunks, "+"), "\nb\nC\nD\n\n\nf");
  assertEquals(sparse(hunks, "-"), "\nb\nc\n\n\nf");
});
