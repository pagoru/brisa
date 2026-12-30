import { classHighlighter, highlightTree } from "@lezer/highlight";
import { parser } from "./javascript/parser.js";

const tsx = parser.configure({ dialect: "jsx ts" });

function classes(code: string) {
  const tree = tsx.parse(code);
  if (tree.toString().includes("⚠")) throw new Error(`Not parsed: ${code}`);
  const found: string[] = [];
  highlightTree(tree, classHighlighter, (from, to, name) => found.push(`${code.slice(from, to)} ${name}`));
  return found;
}

Deno.test("a type parameter with a default is not a tag", () => {
  for (const code of ["const N = <Extra = {},>({ items }: Props<Extra>) => 1;", "const N = <T = string>(a: T) => a;"]) {
    const found = classes(code);
    if (!found.some((it) => /^(Extra|T) tok-typeName/.test(it))) throw new Error(found.join(", "));
  }
});

Deno.test("a tag takes type arguments", () => {
  for (const code of [
    "<NavBar<{ foo: 123 }> items={[{ key: 'home' }]} />;",
    "<List<Item[]>\n  x={1}>hi</List>;",
    "<Table<Map<string, number>> />;",
  ]) classes(code);
});

Deno.test("plain tags and comparisons stay as they were", () => {
  for (const code of ["<a href='x'>b</a>;", "<div hidden />;", "const x = a < b && c > d;", "const f = <T,>(a: T) => a;"]) classes(code);
});
