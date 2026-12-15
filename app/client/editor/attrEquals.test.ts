import { assertEquals } from "jsr:@std/assert@1";
import { EditorState } from "@codemirror/state";
import { javascript } from "@codemirror/lang-javascript";
import { languages } from "@codemirror/language-data";
import { attrEquals } from "./attrEquals.ts";

const run = (doc: string, ext: any) => {
  const at = doc.indexOf("|");
  const state = EditorState.create({ doc: doc.replace("|", ""), extensions: [ext] });
  return attrEquals(state, at)?.insert ?? null;
};
const html = async () => (await languages.find((l) => l.name === "HTML")!.load());
const jsx = javascript({ jsx: true, typescript: true });

Deno.test("JSX: text attributes of plain elements get quotes", () => {
  assertEquals(run("const a = <div className|", jsx), '=""');
  assertEquals(run("const a = <a href|>x</a>", jsx), '=""');
  assertEquals(run('const a = <input type="text" name|', jsx), '=""');
});
Deno.test("JSX: code attributes and components get braces", () => {
  assertEquals(run("const a = <div onClick|", jsx), "={}");
  assertEquals(run("const a = <div style|", jsx), "={}");
  assertEquals(run("const a = <Button label|", jsx), "={}");
  assertEquals(run("const a = <Foo.Bar x|", jsx), "={}");
});
Deno.test("plain = stays plain", () => {
  assertEquals(run("const a|", jsx), null);
  assertEquals(run('const a = <div title="a b|', jsx), null);
  assertEquals(run("const a = <div>{x|}</div>", jsx), null);
  assertEquals(run("const a = <div class|=1", jsx), null);
});
Deno.test("HTML always gets quotes", async () => {
  const h = await html();
  assertEquals(run("<div class|", h), '=""');
  assertEquals(run("<button onclick|", h), '=""');
});
