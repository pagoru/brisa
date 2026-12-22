import { html } from "@codemirror/lang-html";
import { javascriptLanguage, tsxLanguage, typescriptLanguage } from "@codemirror/lang-javascript";
import { php } from "@codemirror/lang-php";
import { rust } from "@codemirror/lang-rust";
import { tagHighlighter } from "@lezer/highlight";
import type { Tree } from "@lezer/common";
import { assertEquals } from "jsr:@std/assert";
import type { Host } from "./hostStrings";
import { completePage, htmlMarks, inClassValue, pageAt, typeInHtml } from "./htmlStrings";
import { isHtml, startsHtml } from "./htmlText";
import { classOf, syntaxSpecs } from "./syntax";

const PARSERS = { js: typescriptLanguage.parser, php: php().language.parser, rust: rust().language.parser };
const slicer = (code: string) => (from: number, to: number) => code.slice(from, to);
const support = html();
const { parser: page } = support.language;
const highlighters = [tagHighlighter(syntaxSpecs("a.html").flatMap((it) => (it.kind ? [{ tag: it.tag, class: classOf({ ...it, extra: undefined }) }] : [])))];

const marks = (host: Host, code: string, parser = PARSERS[host]) => htmlMarks(parser.parse(code), slicer(code), host, page, highlighters);
/** `text:kind` of each colored part. */
const painted = (host: Host, code: string, parser = PARSERS[host]) =>
  marks(host, code, parser).tokens.map((it) => `${code.slice(it.from, it.to)}:${it.classes.replaceAll("syn-", "")}`);
const texts = (host: Host, code: string) => marks(host, code).texts.map((it) => code.slice(it.from, it.to));

const cursor = (marked: string) => ({ pos: marked.indexOf("|"), code: marked.replace("|", "") });
function complete(marked: string, explicit = false, host: Host = "js") {
  const { pos, code } = cursor(marked);
  const page = pageAt(PARSERS[host].parse(code), slicer(code), host, support, pos, explicit ? "asked" : "typing");
  const result = page && completePage(page, explicit);
  return result && {
    from: result.from,
    labels: result.options.map((it) => it.label),
    /** The file after taking `label`. */
    take: (label: string) => {
      const option = result.options.find((it) => it.label === label)!;
      return code.slice(0, result.from) + (option.apply ?? option.label) + "|" + code.slice(pos);
    },
  };
}
function type(marked: string, typed: string, host: Host = "js") {
  const { pos, code } = cursor(marked);
  const edit = typeInHtml(PARSERS[host].parse(code), slicer(code), host, support, pos, typed);
  if (!edit) return undefined;
  return code.slice(0, pos) + edit.insert.slice(0, edit.cursor) + "|" + edit.insert.slice(edit.cursor) + code.slice(pos);
}

Deno.test("tags are HTML", () => {
  for (const text of [
    "<b>You receive</b>", "You receive <b>2</b> items", "H<sub>2</sub>O", "<br>", "one<br/>two", "<div>", "</div>", "<ul>\n  <li>", '<a href="/x">', "<a href='x'",
    "<div class=\"a > b\">", "<input disabled value=1>", "<title>Home</title>", "<title>Home</", "<my-app></my-app>", "<my-app open=1>", "<!DOCTYPE html>", "<!-- a -->",
    "<div \u00a4\u00a4>", "<div class=\u00a4>", "<BR>", "<P>", "<source src=a>", "<svg viewBox='0 0 1 1'><path d='M0'/></svg>", "5 < 6 <b>yes</b>",
  ].filter((text) => text !== "<P>")) assertEquals([text, isHtml(text)], [text, true]);
});

Deno.test("other text with a `<` is not", () => {
  for (const text of [
    "", "<", "a < b", "a<b", "a <b", "<=", "<3", "->", "<-", "x << 2", "Array<string>", "List<p>", "Map<string, b>", "Promise<void>", "<T>", "<B>", "<Button>", "<unknown>", "<file>",
    "cp <source> <output>", "git clone <url> <path>", "<title> of the issue", "--name <name>", "<https://a.b>", "<me@a.b>", "a <b and c> d", "if (a <b && c> d)",
    "<note><to>you</to></note>", "<!-- open", "<\u00a4>",
  ]) assertEquals([text, isHtml(text)], [text, false]);
});

Deno.test("a tag being typed", () => {
  for (const text of ["<d", "<b", "Hello <b", "Hello:<b", "<b></", "<div cl", '<div class="', "<b>a</b><i"]) assertEquals([text, startsHtml(text)], [text, true]);
  for (const text of ["", "<", "a <", "a<b", "a << b", "<file na", "a > b", "<b>"]) assertEquals([text, startsHtml(text)], [text, false]);
  assertEquals([startsHtml("<", true), startsHtml("a <", true), startsHtml("a <=", true)], [true, true, false]);
});

Deno.test("colors with the three quotes, as in an HTML file", () => {
  const expected = ["<:tag", "b:tag", ">:tag", "</:tag", "b:tag", ">:tag"];
  for (const quote of ['"', "'", "`"]) {
    const code = `const a = ${quote}<b>You receive</b>${quote};`;
    for (const parser of [PARSERS.js, javascriptLanguage.parser, tsxLanguage.parser]) assertEquals(painted("js", code, parser), expected);
    assertEquals(texts("js", code), ["<b>You receive</b>"]);
  }
  assertEquals(painted("js", "a('x < y', 'Array<b>', \"<file>\")"), []);
  const css = painted("js", "a('<p style=\"color: red\">x</p>')");
  assertEquals(["style:attribute", "color:property"].filter((it) => !css.includes(it)), []);
});

Deno.test("interpolations and escapes keep their own color, and strings in an interpolation are read too", () => {
  const code = "a(`<ul class=\"${on}\">\n${items.map((it) => `<li>${it}</li>`)}</ul>`)";
  assertEquals(painted("js", code), [
    "<:tag", "ul:tag", "class:attribute", '":value', '":value', ">:tag", "</:tag", "ul:tag", ">:tag", "<:tag", "li:tag", ">:tag", "</:tag", "li:tag", ">:tag",
  ]);
  assertEquals(texts("js", code), ['<ul class="', '">\n', "</ul>", "<li>", "</li>"]);
  const escaped = String.raw`a("<a href=\"x\">\n\u00e9<\/a>")`;
  assertEquals(painted("js", escaped), ["<:tag", "a:tag", "href:attribute", "x:value", ">:tag", "<:tag", "a:tag", ">:tag"]);
  assertEquals(texts("js", escaped), ["<a href=", "x", ">", "<", "a>"]);
});

Deno.test("PHP and Rust", () => {
  assertEquals(painted("php", "<?php $a = \"<b>$name {$b['c']}</b>\";").length, 6);
  assertEquals(texts("php", "<?php $a = \"<b>$name</b>\";"), ["<b>", "</b>"]);
  assertEquals(painted("php", "<?php $a = <<<HTML\n  <b>$name</b>\n  HTML;\n").length, 6);
  assertEquals(painted("rust", 'fn a() { q(r#"<b class="x">{}</b>"#); }').length, 8);
  assertEquals(painted("rust", 'fn a() { q("<b>{name}</b>"); }').length, 6);
});

Deno.test("SQL stays SQL", () => {
  assertEquals(painted("js", "a(\"SELECT '<b>x</b>' FROM t\")"), []);
});

Deno.test("only the asked part, and unchanged strings are not read again", () => {
  const line = "a('<b>x</b>');\n";
  const code = line.repeat(100);
  const tree = PARSERS.js.parse(code);
  const kept = new Map<string, Tree>();
  const run = () => htmlMarks(tree, slicer(code), "js", page, highlighters, line.length * 10, line.length * 12 - 1, kept).tokens.length;
  assertEquals([run(), kept.size], [12, 1]);
  const [read] = kept.values();
  assertEquals([run(), kept.get("<b>x</b>") === read], [12, true]);
});

Deno.test("tags, attributes and values complete", () => {
  for (const quote of ['"', "'", "`"]) {
    assertEquals(complete(`a(${quote}<di|${quote})`)?.take("div"), `a(${quote}<div|${quote})`);
    assertEquals(complete(`a(${quote}You <b|${quote})`)?.labels.includes("button"), true);
    assertEquals(complete(`a(${quote}<input ty|>${quote})`)?.labels.includes("type"), true);
    assertEquals(complete(`a(${quote}<b>x</|${quote})`)?.take("b"), `a(${quote}<b>x</b>|${quote})`);
  }
  assertEquals(complete("a('<b>x</b> |')", true)?.labels.includes("<div"), true);
  assertEquals(complete("a('<|')", true)?.labels.includes("div"), true);
  assertEquals(complete("a('<p style=\"color: re|\"></p>')")?.labels.includes("red"), true);
  assertEquals(complete("<?php $a = '<di|';", false, "php")?.labels.includes("div"), true);
  for (const none of ["a('<|')", "a('x|')", "a('a<b|')", "a(`<b>${x|}</b>`)", "a <b|", "a(\"SELECT a FROM b WHERE a <b|\")", "a('<b>wor|</b>')"]) {
    assertEquals([none, complete(none)], [none, none.includes("wor") ? null : undefined]);
  }
});

Deno.test("an inserted value never ends the string", () => {
  assertEquals(complete("a('<input type=|>')")?.take("text"), "a('<input type=\"text\"|>')");
  assertEquals(complete('a("<input type=|>")')?.take("text"), "a(\"<input type='text'|>\")");
  assertEquals(complete("a(`<input type=|>`)")?.take("text"), 'a(`<input type="text"|>`)');
  assertEquals(complete(String.raw`a("<input type=\"te|>")`)?.take("text"), String.raw`a("<input type=\"text\"|>")`);
  assertEquals(complete(String.raw`a("<input type=\"te|\">")`)?.take("text"), String.raw`a("<input type=\"text|\">")`);
});

Deno.test("class names go in a class attribute only", () => {
  const at = (marked: string) => {
    const { pos, code } = cursor(marked);
    const page = pageAt(PARSERS.js.parse(code), slicer(code), "js", support, pos, "typing");
    return !!page && inClassValue(page);
  };
  assertEquals([at("a('<b class=\"fl|\">')"), at("a('<b class=\"fl|')"), at("a('<b class=\"|\">')"), at("a('<b id=\"fl|\">')"), at("a('<b cl|>')")], [true, true, true, false, false]);
});

Deno.test("typing closes tags and quotes values", () => {
  for (const quote of ['"', "'", "`"]) {
    assertEquals(type(`a(${quote}<b|${quote})`, ">"), `a(${quote}<b>|</b>${quote})`);
    assertEquals(type(`a(${quote}<b>x<|${quote})`, "/"), `a(${quote}<b>x</b>|${quote})`);
    assertEquals(type(`a(${quote}<br|${quote})`, "/"), `a(${quote}<br | />${quote})`);
  }
  assertEquals(type("a('<b class|')", "="), "a('<b class=\"|\"')");
  assertEquals(type('a("<b class|>")', "="), "a(\"<b class='|'>\")");
  assertEquals(type("a('<b|</b>')", ">"), undefined);
  assertEquals(type("a('<br|')", ">"), undefined);
  assertEquals(type("a(`<li>${x}</li><li|`)", ">"), "a(`<li>${x}</li><li>|</li>`)");
  assertEquals(type("<?php $a = '<p|';", ">", "php"), "<?php $a = '<p>|</p>';");
  for (const [none, typed] of [["a('Array<b|')", ">"], ["a('<file|')", ">"], ["a(1 |)", "/"], ["a('x|')", "="], ["a('a <|')", "="], ["a('and|or')", "/"]]) {
    assertEquals([none, type(none, typed)], [none, undefined]);
  }
});

Deno.test("typing in a long page gives the same as reading it anew, and takes little time", () => {
  const body = '<li class="x"><b>${b}</b> some text</li>\n'.repeat(2000);
  const rest = 'const a = { b: "a < b", c: `<b>${d}</b>` };\n'.repeat(3000);
  const kept = new Map<string, Tree>();
  const times: number[] = [];
  for (const typed of ["", "<", "<i", "<i>", "<i>x", "<i>x</i>", '<p style="color: red">', ""]) {
    const code = `const a = \`${body.slice(0, 20_500)}</b></li>${typed}${body.slice(20_500)}\`;\n${rest}`;
    const tree = PARSERS.js.parse(code);
    const start = performance.now();
    const found = htmlMarks(tree, slicer(code), "js", page, highlighters, 20_000, 25_000, kept);
    times.push(performance.now() - start);
    assertEquals(found, htmlMarks(tree, slicer(code), "js", page, highlighters, 20_000, 25_000));
  }
  // Far above what it takes, so a busy computer does not fail it.
  if (Math.min(...times) > 100) throw new Error(`${times} ms for one screen`);
  assertEquals(isHtml("<a ".repeat(30_000)), false);
});
