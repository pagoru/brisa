import { assertEquals, assertNotEquals } from "jsr:@std/assert";
import { asWritten, hashOf, remember, wasShown } from "./shown.ts";

Deno.test("a folder is as Brisa wrote it until something in it changes", () => {
  const files = { "plugin.json": "{}", "src/main.tsx": "a" };
  remember("x", files);
  assertEquals(asWritten("x", { "src/main.tsx": "a", "plugin.json": "{}" }), true);
  assertEquals(asWritten("x", { ...files, "src/main.tsx": "b" }), false);
  assertEquals(asWritten("x", { ...files, "src/new.ts": "" }), false);
  remember("x");
  assertEquals(wasShown("x"), false);
});

Deno.test("text that moves to another file is a change", () => {
  assertNotEquals(hashOf({ a: "bc" }), hashOf({ ab: "c" }));
  assertNotEquals(hashOf({ a: "", b: "x" }), hashOf({ a: "x", b: "" }));
});
