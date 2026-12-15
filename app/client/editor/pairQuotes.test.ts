import { assertEquals } from "jsr:@std/assert@1";
import { EditorState } from "@codemirror/state";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { quoteAction } from "./pairQuotes.ts";

const act = (doc: string, text: string, ext = javascript({ typescript: true })) => {
  const at = doc.indexOf("|");
  const state = EditorState.create({ doc: doc.replace("|", ""), extensions: [ext] });
  return quoteAction(state, at, text);
};

Deno.test("pairs before a word, comma, dot or opening bracket", () => {
  assertEquals(act("const a = |foo", '"'), "pair");
  assertEquals(act("const a = [|, 2]", "'"), "pair");
  assertEquals(act("x = |.length", "`"), "pair");
  assertEquals(act("f(|(a))", '"'), "pair");
});
Deno.test("leaves closeBrackets' own cases alone", () => {
  assertEquals(act("const a = |", '"'), null);
  assertEquals(act("f(|)", "'"), null);
  assertEquals(act('const a = "x|"', '"'), null);
});
Deno.test("apostrophes, escapes and comments stay plain", () => {
  assertEquals(act("don|t", "'"), null);
  assertEquals(act("// it|, ok", "'"), "plain");
  assertEquals(act("const a = '\\|,'", "'"), null);
});
Deno.test("json pairs double quotes only", () => {
  assertEquals(act('{ |, "b": 1 }', '"', json()), "pair");
  assertEquals(act("{ |, 1 }", "'", json()), null);
});

Deno.test("composed (dead key) quotes also pair at the end of the file and before whitespace", () => {
  const js = javascript({ typescript: true });
  const act2 = (doc: string, text: string) => {
    const at = doc.indexOf("|");
    return quoteAction(EditorState.create({ doc: doc.replace("|", ""), extensions: [js] }), at, text, true);
  };
  assertEquals(act2("const a = |", '"'), "pair");
  assertEquals(act2("f(|)", "'"), "pair");
  assertEquals(act2("don|", "'"), null);
});
