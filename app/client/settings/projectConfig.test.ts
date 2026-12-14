import { deepStrictEqual as assertEquals } from "node:assert";
import { edit, isVersion, read } from "./projectConfig";

Deno.test("keeps comments, unknown keys and layout when editing", () => {
  const text = `{\n\t// pins\n\t"toolchain": { "deno": "2.9.6" },\n\t"extra": [1,],\n}\n`;
  const next = edit(text, ["prettier", "singleQuote"], true);
  assertEquals(next.includes("// pins"), true);
  assertEquals(next.includes(`"extra": [1,]`), true);
  assertEquals(next.includes("\t\"prettier\""), true);
  assertEquals(read(next).prettier, { singleQuote: true });
  assertEquals(read(next).toolchain, { deno: "2.9.6" });
});

Deno.test("removing the last value removes its section", () => {
  const next = edit(`{ "toolchain": { "deno": "2.9.6" }, "x": 1 }`, ["toolchain", "deno"], undefined);
  assertEquals(JSON.parse(next), { x: 1 });
});

Deno.test("creates the file content, ignores wrong values, detects broken text", () => {
  assertEquals(JSON.parse(edit("", ["toolchain", "node"], "22.11.0")), { toolchain: { node: "22.11.0" } });
  assertEquals(read(`{ "prettier": { "printWidth": "x", "semi": false } }`).prettier, { semi: false });
  assertEquals(read(`{ "toolchain": `).broken, true);
  assertEquals([isVersion("2.9.6"), isVersion("^2.9"), isVersion("23.0.0-rc.1")], [true, false, true]);
});

Deno.test("preview detection is on unless brisa.json turns it off", () => {
  assertEquals(read("").preview.detect, true);
  const off = edit("{}", ["preview", "detect"], false);
  assertEquals(JSON.parse(off), { preview: { detect: false } });
  assertEquals(read(off).preview.detect, false);
  assertEquals(JSON.parse(edit(off, ["preview", "detect"], undefined)), {});
});
