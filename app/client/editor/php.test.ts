import { highlightTree, tagHighlighter } from "@lezer/highlight";
import { languageFor } from "./language.ts";
import { syntaxSpecs } from "./syntax.ts";

/** `text:color` for every piece of `code` the grammar colors. */
async function colored(name: string, code: string) {
  const support = (await languageFor(name))!;
  const specs = syntaxSpecs(name).filter((s) => s.color);
  const style = tagHighlighter(specs.map(({ tag, color }) => ({ tag, class: /--(?:syn-)?([\w-]+)/.exec(color!)![1] })));
  const found: string[] = [];
  highlightTree(support.language.parser.parse(code), style, (from, to, color) => found.push(`${code.slice(from, to)}:${color.split(" ").at(-1)}`));
  return found;
}

const has = (found: string[], ...expected: string[]) => {
  for (const one of expected) if (!found.includes(one)) throw new Error(`${one} missing in ${found.join(" | ")}`);
};

Deno.test("PHP is colored, and the HTML around it too", async () => {
  for (const name of ["a.php", "view.phtml", "db.inc", "my.module", "my.install"]) {
    const found = await colored(name, `<p class="x">Hi</p>\n<?php\nfunction greet(string $who) { return "a"; }\n$n = 12; // note\n?>`);
    has(found, "p:tag", "function:keyword", "greet:function", "$who:property", "return:keyword", "$n:property", "12:number", "// note:comment");
  }
});

Deno.test("names in PHP carry what they are, for color schemes", async () => {
  const { parser } = (await languageFor("a.php"))!.language;
  const style = tagHighlighter(syntaxSpecs("a.php").map(({ tag, extra }) => ({ tag, class: extra ?? "other" })));
  const code = `<?php class A extends B { function m(\\X\\Thing $p) { $v = new C(); return strlen($v) . D::K . LIMIT . D::make(); } }`;
  const found: string[] = [];
  highlightTree(parser.parse(code), style, (from, to, name) => found.push(`${code.slice(from, to)}:${name.split(" ").at(-1)}`));
  has(found, "A:class-name", "B:class-name", "Thing:class-name", "$p:parameter", "$v:variable", "C:class-name", "strlen:call", "D:class-name", "K:constant", "LIMIT:constant");
  if (found.some((it) => /^(make|m):constant$/.test(it))) throw new Error("a method is a function, not a constant");
});
