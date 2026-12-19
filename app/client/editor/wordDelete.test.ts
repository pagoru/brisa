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
Deno.test("punctuation run, then dotted chain", () => {
  assertEquals(run('e">{t("setup.steps.welcome.title")}'), 'e">{t("setup.steps.welcome.title');
  assertEquals(run('e">{t("setup.steps.welcome.title'), 'e">{t("');
});
Deno.test("blank space across lines goes alone", () => {
  assertEquals(run("a\n   "), "a");
});
