import { assertEquals } from "jsr:@std/assert@1";
import { EditorState } from "@codemirror/state";
import { json } from "@codemirror/lang-json";
import { unquotedKey } from "./jsonKeys.ts";

const find = (doc: string) => {
  const state = EditorState.create({ doc, extensions: [json()] });
  const key = unquotedKey(state, doc.length);
  return key && doc.slice(key.from, key.to);
};

Deno.test("an unquoted key after { or , is found", () => {
  assertEquals(find("{ name"), "name");
  assertEquals(find('{\n  "a": 1,\n  my-key'), "my-key");
});
Deno.test("values, strings and arrays are left alone", () => {
  assertEquals(find('{ "a": b'), null);
  assertEquals(find('{ "a b'), null);
  assertEquals(find("[1, x"), null);
  assertEquals(find("// note"), null);
});
