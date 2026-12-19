import { assertEquals } from "jsr:@std/assert@1";
import { describe } from "./hover.ts";

Deno.test("describe finds the kind and name of a signature", () => {
  assertEquals(describe("function parseArgs<T>(args: string[]): Args<T>"), { kind: "function", name: "parseArgs" });
  assertEquals(describe("(method) Foo.bar(): void"), { kind: "method", name: "Foo.bar" });
  assertEquals(describe("const x: number"), { kind: "const", name: "x" });
  assertEquals(describe("(local var) y: string"), { kind: "var", name: "y" });
  assertEquals(describe("module src/a.ts").name, undefined);
});
