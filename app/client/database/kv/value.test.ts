import { deepStrictEqual as assertEquals, throws } from "node:assert/strict";
import { keyOf, textOf, U64, valueOf } from "./value.ts";

Deno.test("every kind of value comes back as it was", () => {
  const value = { a: "it's \"x\"\n", b: -1.5, c: 10n, d: new Date(0), e: new Uint8Array([1, 2]), f: new Set(["x"]), g: new Map([["k", { n: null }]]), h: new U64(7n), "i-j": [true, undefined] };
  assertEquals(valueOf(textOf(value)), value);
  assertEquals(valueOf(textOf(value, 20)), value);
});

Deno.test("keys and mistakes", () => {
  assertEquals(keyOf('["users", 1, 2n, true]'), ["users", 1, 2n, true]);
  assertEquals(keyOf("", true), []);
  assertEquals(valueOf("{ a: 1, // note\n b: 'x' }"), { a: 1, b: "x" });
  throws(() => keyOf("[]"), /at least one/);
  throws(() => keyOf('["a", {}]'), /parts of a key/);
  throws(() => valueOf("{ a: paid }"), /Line 1: paid is a name/);
  throws(() => valueOf("{ a: 1,, }"), /Line 1/);
  throws(() => valueOf("fetch('x')"), /not a value/);
});
