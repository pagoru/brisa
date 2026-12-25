import { assertEquals } from "jsr:@std/assert@1";
import { wordDeleteStart } from "./wordDelete";

const run = (s: string) => s.slice(0, wordDeleteStart(s));

Deno.test("indentation stays when the word on the line goes", () => {
  assertEquals(run("<form\n   onCli"), "<form\n   ");
  assertEquals(run("const a = {\n\tfoo"), "const a = {\n\t");
});
Deno.test("word with the space after it", () => {
  assertEquals(run("<div "), "<");
});
Deno.test("punctuation run, then one word", () => {
  assertEquals(run('e">{t("setup.steps.welcome.title")}'), 'e">{t("setup.steps.welcome.title');
  assertEquals(run('e">{t("setup.steps.welcome.title'), 'e">{t("setup.steps.welcome.');
});
Deno.test("a dotted name goes one word per press, with the dot after it", () => {
  const seen: string[] = [];
  for (let s = "System.api.load.asdasd.asdasd"; s;) seen.push(s = run(s));
  assertEquals(seen, ["System.api.load.asdasd.", "System.api.load.", "System.api.", "System.", ""]);
});
Deno.test("a dot with no word before it is punctuation", () => {
  assertEquals(run("a\n  ."), "a\n  ");
  assertEquals(run("foo?."), "foo");
  assertEquals(run("[...args"), "[...");
});
Deno.test("blank space across lines goes alone", () => {
  assertEquals(run("a\n   "), "a");
});
