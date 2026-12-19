import { assertEquals } from "jsr:@std/assert@1";
import { EditorState } from "npm:@codemirror/state@6";
import { findBlocks, isLibraryFile, parseJsdoc, reshapes } from "./jsdoc.ts";

Deno.test("parseJsdoc splits the description from the tags and keeps fenced @ lines", () => {
  const raw = "/**\n * Hello `x`.\n *\n * ```ts\n * @not a tag\n * ```\n *\n * @param a The a\n * more\n * @deprecated Use b.\n */";
  const { docs, tags } = parseJsdoc(raw);
  assertEquals(docs, "Hello `x`.\n\n```ts\n@not a tag\n```");
  assertEquals(tags, [{ name: "param", text: "a The a\nmore" }, { name: "deprecated", text: "Use b." }]);
});

Deno.test("findBlocks needs code right after the comment", () => {
  const state = EditorState.create({ doc: "/** a */\nexport const a = 1;\n\n/** b */\n// x\n/** c */\n" });
  assertEquals(findBlocks(state).map((b) => b[2]), ["export const a = 1;"]);
});

Deno.test("isLibraryFile", () => {
  assertEquals(isLibraryFile("/p/node_modules/a/index.js"), true);
  assertEquals(isLibraryFile("/p/src/a.ts"), false);
  assertEquals(isLibraryFile("/x/a.d.ts"), true);
});

Deno.test("typing in plain code does not reshape the blocks, a comment mark or the line under one does", () => {
  const text = "const a = 1;\n\n/** Doc. */\nfunction f() {}\n";
  const state = EditorState.create({ doc: text });
  const blocks = findBlocks(state);
  const change = (from: number, insert: string, to = from) => state.update({ changes: { from, to, insert } });
  assertEquals(reshapes(change(5, "x"), blocks), false);
  assertEquals(reshapes(change(5, "/"), blocks), true);
  assertEquals(reshapes(change(text.indexOf("Doc"), "x"), blocks), true);
  assertEquals(reshapes(change(text.indexOf("function") + 3, "x"), blocks), true);
});
