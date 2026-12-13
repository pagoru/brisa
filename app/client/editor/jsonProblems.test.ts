import { assertEquals } from "jsr:@std/assert@1";
import { jsonProblems } from "./jsonProblems.ts";

const msgs = (text: string, path = "/a/data.json") => jsonProblems(text, path).map((p) => `${p.error ? "E" : "W"} ${p.message}`);

Deno.test("valid JSON has no problems", () => {
  assertEquals(msgs('{"a": [1, 2, {"b": null}]}'), []);
});

Deno.test("syntax errors are errors", () => {
  assertEquals(msgs('{"a" 1}').length > 0, true);
  assertEquals(msgs('{"a": 1').length > 0, true);
  assertEquals(msgs("{a: 1}").length > 0, true);
});

Deno.test("a trailing comma is an error in data.json, fine in deno.json", () => {
  assertEquals(msgs('{"a": 1,}'), ["E Trailing comma is not allowed in JSON"]);
  assertEquals(msgs('[1,]'), ["E Trailing comma is not allowed in JSON"]);
  assertEquals(msgs('{"a": 1,}', "/p/deno.json"), []);
});

Deno.test("comments warn in data.json only", () => {
  assertEquals(msgs('{"a": 1 // x\n}'), ["W Comments are not allowed in JSON"]);
  assertEquals(msgs('{"a": 1 // x\n}', "/p/tsconfig.json"), []);
  assertEquals(msgs('{"a": 1 // x\n}', "/p/a.jsonc"), []);
});

Deno.test("duplicate keys warn, in the same object only", () => {
  assertEquals(msgs('{"a": 1, "a": 2}'), ['W Duplicate key "a"']);
  assertEquals(msgs('{"a": {"a": 1}, "b": {"a": 2}}'), []);
});

Deno.test("positions are 1-based lines and 0-based columns", () => {
  const [p] = jsonProblems('{\n  "a": 1,\n  "a": 2\n}', "x.json");
  assertEquals([p.line, p.column], [3, 2]);
});
