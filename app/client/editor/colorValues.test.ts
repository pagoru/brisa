import { findColors, rewrite, type Kind } from "./colorValues";

const same = (actual: unknown, expected: unknown) => {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== b) throw new Error(`${a} != ${b}`);
};
const texts = (line: string, kind: Kind) => findColors(line, kind).map((it) => it.text);

Deno.test("finds the usual notations", () => {
  same(texts("a: #fff #FF000080 rgb(0 0 0 / 50%) hsla(10, 50%, 50%, 0.5) oklch(0.7 0.1 200)", "style"),
    ["#fff", "#FF000080", "rgb(0 0 0 / 50%)", "hsla(10, 50%, 50%, 0.5)", "oklch(0.7 0.1 200)"]);
  same(texts("material.color = 0xff8800;", "script"), ["0xff8800"]);
  same(texts("rgb(var(--a), 0, 0) rgb(${r}, 0, 0) #12345", "script"), []);
});

Deno.test("named colors only where used as colors", () => {
  same(texts("  border: 1px solid red;", "style"), ["red"]);
  same(texts(".red tan:hover { --blue: var(--red) }", "style"), []);
  same(texts(`style={{ color: "red", background: 'navy' }}`, "script"), ["red", "navy"]);
  same(texts(`<path fill="teal" />`, "other"), ["teal"]);
  same(texts("const color = red; const tan = 1; // green light", "script"), []);
});

Deno.test("skips what only looks like hex", () => {
  same(texts("#add { color: #000 }", "style"), ["#000"]);
  same(texts("fixes #123, see &#169; and [x](#bad) href=\"#fed\"", "other"), []);
});

Deno.test("converts to the picker's hex", () => {
  const hex = (line: string) => findColors(line, "style")[0].hex;
  same(hex("a: hsl(120deg 100% 25%)"), "#008000");
  same(hex("a: rgb(100%, 0%, 0%)"), "#ff0000");
  same(hex("a: hwb(0 0% 0%)"), "#ff0000");
  same(hex("a: lab(50% 0 0)"), undefined);
});

Deno.test("writes a picked color in the same notation", () => {
  same(rewrite("#FFF", "#112233"), "#123");
  same(rewrite("#fff8", "#123456"), "#12345688");
  same(rewrite("#ABCDEF", "#00ff00"), "#00FF00");
  same(rewrite("0xFF0000", "#00ff00"), "0x00FF00");
  same(rewrite("rgba(1, 2, 3, 0.5)", "#102030"), "rgba(16, 32, 48, 0.5)");
  same(rewrite("hsl(0 0% 0% / 40%)", "#ff0000"), "hsl(0 100% 50% / 40%)");
  same(rewrite("red", "#00ff00"), "#00ff00");
});
