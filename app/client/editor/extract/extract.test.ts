/** `«»` marks what is selected and `|` the cursor. In the results `‹›` marks each place of the new name. */
import { history, undo } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { assertEquals } from "jsr:@std/assert@1";
import { languageFor as grammarFor } from "../language.ts";
import { Extractor, languageFor, type Extraction } from "./extract.ts";
import { luaTree } from "./lua.ts";

async function open(path: string, marked: string) {
  const from = marked.indexOf(marked.includes("«") ? "«" : "|");
  const to = marked.includes("»") ? marked.indexOf("»") - 1 : from;
  const doc = marked.replace(/[«»]/g, "").replace(marked.includes("«") ? "" : "|", "");
  const grammar = await grammarFor(path);
  const state = EditorState.create({ doc, extensions: [grammar!, indentUnit.of("  "), EditorState.allowMultipleSelections.of(true)] });
  const extractor = Extractor.of(state, languageFor(path)!);
  if ("error" in extractor) throw new Error(extractor.error);
  return { state, extractor, from, to };
}

async function extract(path: string, marked: string, all = false) {
  const { state, extractor, from, to } = await open(path, marked);
  const found = extractor.at({ from, to });
  if ("error" in found) return found.error;
  const next = state.update(extractor.apply(found, all ? found.all : [found.node])).state;
  let text = next.doc.toString();
  for (const { from, to } of [...next.selection.ranges].reverse()) text = `${text.slice(0, from)}‹${text.slice(from, to)}›${text.slice(to)}`;
  // What comes out still parses.
  const tree = path.endsWith(".lua") ? luaTree(next.doc.toString()) : (await grammarFor(path))!.language.parser.parse(next.doc.toString());
  if (!tree) throw new Error(`does not parse:\n${text}`);
  tree.iterate({ enter: (n) => { if (n.type.isError) throw new Error(`does not parse:\n${text}`); } });
  return text;
}
const cases = (path: string, list: [string, string][], all = false) => async () => {
  for (const [code, want] of list) assertEquals(await extract(path, code, all), want);
};

Deno.test("TypeScript: declares it above the statement", cases("a.ts", [
  ["foo(«user.name»);", "const ‹name› = user.name;\nfoo(‹name›);"],
  ["function f() {\n  return « a.b() » + 1;\n}\n", "function f() {\n  const ‹b› = a.b();\n  return  ‹b›  + 1;\n}\n"],
  ["if (x) {\n  y();\n} else if («a.ok») {\n  z();\n}", "if (x) {\n  y();\n} else {\n  const ‹ok› = a.ok;\n  if (‹ok›) {\n    z();\n  }\n}"],
  ["if (x) y(«a + b»);\nelse z();", "if (x) {\n  const ‹result› = a + b;\n  y(‹result›);\n}\nelse z();"],
  ["switch (q) {\n  case 1:\n    g(«a.b»);\n}", "switch (q) {\n  case 1:\n    const ‹b› = a.b;\n    g(‹b›);\n}"],
  ["export default «a.b»;\n", "const ‹b› = a.b;\nexport default ‹b›;\n"],
  ["const t = `x${«a.b»}`\nfoo()\n", "const ‹b› = a.b\nconst t = `x${‹b›}`\nfoo()\n"],
  ["a()\n;(g)(«a.b»)\n", "a()\n;const ‹b› = a.b; (g)(‹b›)\n"],
  ["function f() {\n  (g)(«a.b»)\n}\n", "function f() {\n  const ‹b› = a.b;\n  (g)(‹b›)\n}\n"],
  ["f(«(a + b)») * 2;\n", "const ‹result› = a + b;\nf(‹result›) * 2;\n"],
]));

Deno.test("TypeScript: a statement that is only the expression becomes the declaration", cases("a.ts", [
  ["«getUser(1)»;", "const ‹user› = getUser(1);"],
  ["if (a) «new Foo()»;", "if (a) {\n  const ‹foo› = new Foo();\n}"],
]));

Deno.test("TypeScript: an arrow function without braces gets them", cases("a.ts", [
  ["const f = (a) => g(«a.b»);\n", "const f = (a) => {\n  const ‹b› = a.b;\n  return g(‹b›);\n};\n"],
  ["const f = (a) => ({ b: «a.b» });\n", "const f = (a) => {\n  const ‹b› = a.b;\n  return ({ b: ‹b› });\n};\n"],
  ["const f = (a) => g(\n  «a.b»,\n);\n", "const f = (a) => {\n  const ‹b› = a.b;\n  return g(\n    ‹b›,\n  );\n};\n"],
]));

Deno.test("JSX: declares it outside the element", cases("a.tsx", [
  ["const C = ({ a }) => <p c={«a.b»}>{a.c}</p>;\n", "const C = ({ a }) => {\n  const ‹b› = a.b;\n  return <p c={‹b›}>{a.c}</p>;\n};\n"],
  ["function C() {\n  return (\n    <ul>\n      «<li>\n        a\n      </li>»\n    </ul>\n  );\n}\n", "function C() {\n  const ‹element› = <li>\n    a\n  </li>;\n  return (\n    <ul>\n      {‹element›}\n    </ul>\n  );\n}\n"],
]));

Deno.test("Rust", cases("a.rs", [
  ["fn m() {\n    f(«a.b(1)? + 2»);\n}\n", "fn m() {\n    let ‹result› = a.b(1)? + 2;\n    f(‹result›);\n}\n"],
  ["fn m() -> i32 {\n    «get_total(1)»\n}\n", "fn m() -> i32 {\n    let ‹total› = get_total(1);\n    ‹total›\n}\n"],
  ["fn m() {\n    «userName(1)»;\n}\n", "fn m() {\n    let ‹user_name› = userName(1);\n}\n"],
  ["fn m() {\n  match x {\n    1 => g(«v.len()»),\n    _ => 2,\n  }\n}\n", "fn m() {\n  match x {\n    1 => {\n      let ‹len› = v.len();\n      g(‹len›)\n    },\n    _ => 2,\n  }\n}\n"],
  ["fn m() {\n  let c = |a| g(«a + 1»);\n}\n", "fn m() {\n  let c = |a| {\n    let ‹result› = a + 1;\n    g(‹result›)\n  };\n}\n"],
  ["fn m() {\n  «a.items».iter();\n}\n", "fn m() {\n  let ‹items› = &a.items;\n  ‹items›.iter();\n}\n"],
  ["fn m() {\n  let x = «x.a»;\n}\n", "fn m() {\n  let ‹a› = x.a;\n  let x = ‹a›;\n}\n"],
]));

Deno.test("PHP", cases("a.php", [
  ["<?php\nfunction f($a) {\n  return g(«$a->getName()»);\n}\n", "<?php\nfunction f($a) {\n  $‹name› = $a->getName();\n  return g($‹name›);\n}\n"],
  ["<?php\nif ($a) f(«$b['key']»);\n", "<?php\nif ($a) {\n  $‹key› = $b['key'];\n  f($‹key›);\n}\n"],
  ["<?php\nif ($a):\n  f(«$b + 1»);\nendif;\n", "<?php\nif ($a):\n  $‹result› = $b + 1;\n  f($‹result›);\nendif;\n"],
  ["<?php\n«new Foo(1)»;\n", "<?php\n$‹foo› = new Foo(1);\n"],
]));

Deno.test("Lua", cases("a.lua", [
  ["local function f(a)\n  return g(«a.b.name»)\nend\n", "local function f(a)\n  local ‹name› = a.b.name\n  return g(‹name›)\nend\n"],
  ["if a then f(«#b + 1») end\n", "if a then local ‹result› = #b + 1 f(‹result›) end\n"],
  ["«obj:getName \"x\"»\n", "local ‹name› = obj:getName \"x\"\n"],
  ["-- c\nt = { [1] = «x[[y]]», z = function(...) return ... end }\n", "-- c\nlocal ‹value› = x[[y]]\nt = { [1] = ‹value›, z = function(...) return ... end }\n"],
]));

Deno.test("the same expression, in all its places", cases("a.ts", [
  ["f(a.b);\nif (c) {\n  g(«a.b»);\n}\n", "const ‹b› = a.b;\nf(‹b›);\nif (c) {\n  g(‹b›);\n}\n"],
  // Not where `a` is another one, or has changed.
  ["f(«a.b»);\nl.map((a) => a.b);\n", "const ‹b› = a.b;\nf(‹b›);\nl.map((a) => a.b);\n"],
  ["f(«a.b»);\na = c;\nf(a.b);\n", "const ‹b› = a.b;\nf(‹b›);\na = c;\nf(a.b);\n"],
  ["f(«a.b»);\nwhile (c) {\n  g(a.b);\n  a = c;\n}\n", "const ‹b› = a.b;\nf(‹b›);\nwhile (c) {\n  g(a.b);\n  a = c;\n}\n"],
  ["f(«this.b»);\nfunction g() { return this.b; }\n", "const ‹b› = this.b;\nf(‹b›);\nfunction g() { return this.b; }\n"],
  // Not where it is worked out on each turn, or when the function is called.
  ["f(«a.b»);\nwhile (a.b) g();\n", "const ‹b› = a.b;\nf(‹b›);\nwhile (a.b) g();\n"],
  ["f(«a.b»);\nfunction g(x = a.b) {}\n", "const ‹b› = a.b;\nf(‹b›);\nfunction g(x = a.b) {}\n"],
  // A declaration in one case does not run for the others.
  ["switch (q) {\n  case 1:\n    f(«a.b»);\n    break;\n  default:\n    g(a.b);\n}\n", "const ‹b› = a.b;\nswitch (q) {\n  case 1:\n    f(‹b›);\n    break;\n  default:\n    g(‹b›);\n}\n"],
  ["switch (q) {\n  case 1:\n    f(«a.b»);\n    g(a.b);\n}\n", "switch (q) {\n  case 1:\n    const ‹b› = a.b;\n    f(‹b›);\n    g(‹b›);\n}\n"],
  ["f(«arguments[0]»);\nh(function () { return arguments[0]; });\n", "const ‹argument› = arguments[0];\nf(‹argument›);\nh(function () { return arguments[0]; });\n"],
  // Called above its place, it would find no value yet.
  ["g();\nfunction g() { return a.b; }\nlog(«a.b»);\n", "g();\nfunction g() { return a.b; }\nconst ‹b› = a.b;\nlog(‹b›);\n"],
  // Other functions are another scope.
  ["function f() {\n  return «'some'»;\n}\ng('some');\n", "function f() {\n  const ‹some› = 'some';\n  return ‹some›;\n}\ng('some');\n"],
], true));

Deno.test("the same expression in the other languages", async () => {
  assertEquals(await extract("a.rs", "fn m() {\n  f(«a.b()»);\n  g(a.b());\n  let a = 1;\n  g(a.b());\n}\n", true), "fn m() {\n  let ‹b› = a.b();\n  f(‹b›);\n  g(‹b›);\n  let a = 1;\n  g(a.b());\n}\n");
  assertEquals(await extract("a.rs", "fn m() {\n  let n = «a.b».len();\n  let v = a.b;\n}\n", true), "fn m() {\n  let ‹b› = &a.b;\n  let n = ‹b›.len();\n  let v = a.b;\n}\n");
  assertEquals(await extract("a.php", "<?php\nf(«$a['$key']»);\n"), "<?php\n$‹value› = $a['$key'];\nf($‹value›);\n");
  assertEquals(await extract("a.php", "<?php\nforeach ($l as $v) {\n  f(«$v->a»);\n}\ng($v->a);\n", true), "<?php\nforeach ($l as $v) {\n  $‹a› = $v->a;\n  f($‹a›);\n}\ng($v->a);\n");
  assertEquals(await extract("a.lua", "f(«a.b»)\ng(a.b)\na = 1\ng(a.b)\n", true), "local ‹b› = a.b\nf(‹b›)\ng(‹b›)\na = 1\ng(a.b)\n");
});

Deno.test("a name does not join the word beside it", async () => {
  assertEquals(await extract("a.ts", "function f() {\n  return«'hola'»;\n}\n"), "function f() {\n  const ‹hola› = 'hola';\n  return ‹hola›;\n}\n");
  assertEquals(await extract("a.ts", "f(«'hola'»in b);\n"), "const ‹hola› = 'hola';\nf(‹hola› in b);\n");
  assertEquals(await extract("a.lua", "print «'hola'»\n"), "local ‹hola› = 'hola'\nprint (‹hola›)\n");
  assertEquals(await extract("a.lua", "f«{ 1 }»\n"), "local ‹options› = { 1 }\nf(‹options›)\n");
  assertEquals(await extract("a.lua", "constructor = «a.b»\nx = 1 constructor()\n"), "local ‹b› = a.b\nconstructor = ‹b›\nx = 1 constructor()\n");
});

Deno.test("PHP: the cases of a switch", cases("a.php", [
  ["<?php\nswitch ($q) {\n  default:\n    f(«$a->b»);\n}\n", "<?php\nswitch ($q) {\n  default:\n    $‹b› = $a->b;\n    f($‹b›);\n}\n"],
  ["<?php\nswitch ($q) {\n  case 1:\n    f(«$a->b»);\n    break;\n  default:\n    g($a->b);\n}\n", "<?php\n$‹b› = $a->b;\nswitch ($q) {\n  case 1:\n    f($‹b›);\n    break;\n  default:\n    g($‹b›);\n}\n"],
], true));

Deno.test("a name that is taken is not suggested", cases("a.ts", [
  ["const name = 1;\nf(«user.name»);\n", "const name = 1;\nconst ‹userName› = user.name;\nf(‹userName›);\n"],
  ["const value = 1, number = 2;\nf(«3»);\n", "const value = 1, number = 2;\nconst ‹number2› = 3;\nf(‹number2›);\n"],
  ["const $name = 1;\nf(«user.name»);\n", "const $name = 1;\nconst ‹name› = user.name;\nf(‹name›);\n"],
  ["const text = 1;\nf(«$text»);\n", "const text = 1;\nconst ‹value› = $text;\nf(‹value›);\n"],
  ["f(«a.class»);\n", "const ‹aClass› = a.class;\nf(‹aClass›);\n"],
]));

Deno.test("what cannot be a variable says so", async () => {
  const no: [string, string, RegExp][] = [
    ["a.ts", "f(a + «b + c»);", /whole expression/],
    ["a.ts", "«const a» = 1;", /whole expression/],
    ["a.ts", "«a.b»(1);", /whole call/],
    ["a.ts", "«a?.b».c;", /whole chain/],
    ["a.ts", "«a.b» = 1;", /written to/],
    ["a.ts", "while («a.b») c();", /each turn/],
    ["a.ts", "for (let i = 0; i < «a.b»; i++) c();", /each turn/],
    ["a.ts", "const a = f(), b = «a.c»;", /same statement/],
    ["a.ts", "function f(a = «b.c») {}", /no place/],
    ["a.ts", "class A { p = «b.c»; }", /no place/],
    ["a.ts", "type A = typeof «b.c»;", /type/],
    ["a.ts", "import a from «'b'»;", /whole expression/],
    ["a.rs", "const A: i32 = «1 + 2»;", /no place/],
    ["a.rs", "fn f() { match x { n if «n > 1» => 2, _ => 3 } }", /no place/],
    ["a.php", "<b><?= «$a->b» ?></b>", /<\?=/],
    ["a.php", "<?php $f = fn($a) => «$a->b»;", /arrow function/],
    ["a.rs", "fn f() { «a.items».push(1); }", /may change/],
    ["a.rs", "fn f() { «a.items».split_off(1); }", /may change/],
    ["a.ts", "«(a.b)»();", /whole call/],
    ["a.ts", "(«a.b»)();", /whole call/],
    ["a.ts", "for («a.b» of c) d();", /written to/],
    ["a.ts", "function f() { «'use strict'»; }", /whole expression/],
    ["a.php", "<?php foreach ($l as «$a->b») c();", /written to/],
    ["a.lua", "function «f»() end", /whole expression/],
    ["a.rs", "fn f() { «a.b».items[0].push(1); }", /may change/],
    ["a.rs", "fn f() { «v.iter()».next(); }", /may change/],
    ["a.php", "<?php if ($a) f(); elseif («$a->b») g();", /ones before/],
    ["a.php", "<?php switch ($a) { case «$a->b»: g(); }", /no place/],
    ["a.lua", "if a then f() elseif «a.b» then g() end", /ones before/],
    ["a.lua", "repeat f() until «a.b»", /each turn/],
  ];
  for (const [path, code, why] of no) {
    const said = await extract(path, code);
    if (!why.test(said)) throw new Error(`${code}\n${said}`);
  }
});

Deno.test("without a selection, the expressions around the cursor from the smallest", async () => {
  const around = async (path: string, code: string) => {
    const { extractor, from } = await open(path, code);
    return extractor.around(from).map((it) => extractor.label(it.node));
  };
  assertEquals(await around("a.ts", "const x = f(a.b| + 1, 2);"), ["a.b", "a.b + 1", "f(a.b + 1, 2)"]);
  assertEquals(await around("a.ts", "l.map((i) => {\n  g(i.a|);\n});"), ["i.a", "g(i.a)"]);
  assertEquals(await around("a.lua", "x = f(a.b|) .. 'c'"), ["a.b", "f(a.b)", "f(a.b) .. 'c'"]);
  assertEquals(await around("a.ts", "const |x = 1;"), []);
});

Deno.test("keeps the line endings of the file, and undo takes one step", async () => {
  const doc = "function f() {\r\n  return g(\r\n    a.b,\r\n  );\r\n}\r\n";
  let state = EditorState.create({ doc, extensions: [(await grammarFor("a.ts"))!, EditorState.lineSeparator.of("\r\n"), history()] });
  const extractor = Extractor.of(state, "js") as Extractor;
  const from = state.doc.toString().indexOf("a.b");
  const found = extractor.at({ from, to: from + 3 }) as Extraction;
  state = state.update(extractor.apply(found, found.all)).state;
  assertEquals(state.sliceDoc(), "function f() {\r\n  const b = a.b;\r\n  return g(\r\n    b,\r\n  );\r\n}\r\n");
  undo({ state, dispatch: (tr) => (state = tr.state) });
  assertEquals(state.sliceDoc(), doc);
});

Deno.test("Lua: reads the language, and says when it cannot", () => {
  const good = [
    "#!/usr/bin/lua\nlocal a <const>, b = 1, 0xFF\nfor i = 1, 10, 2 do goto x ::x:: end\nfor k, v in pairs(t) do break end",
    "a.b[1]:c{1; 2, x = 3}'s'.d = not -2^-3 .. [==[ ]] ]==] --[[ c\n]] return",
    "function a.b:c(x, ...) return ..., x end; do ; end while a do end repeat until b",
    "if a then elseif b then else end return a and b or c == d ~= e // f % 1e-3 << 2",
  ];
  for (const code of good) if (!luaTree(code)) throw new Error(code);
  for (const code of ["local = 1", "f(", "a.b", "if a then", "end", "x = 'a"]) if (luaTree(code)) throw new Error(code);
});
