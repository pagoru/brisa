import { deepStrictEqual as assertEquals } from "node:assert";
import { isZip, markZip } from "./zip";

Deno.test("a zip is known by its extension, or once its content said so", () => {
  assertEquals(["/p/a.zip", "/p/A.JAR", "/p/a.tar.gz", "/p/zip"].map(isZip), [true, true, false, false]);
  assertEquals(isZip("/p/template"), false);
  markZip("/p/template");
  assertEquals(isZip("/p/template"), true);
  // Only the zip itself: what is in it is an ordinary file.
  assertEquals(isZip("/p/template/src/a.ts"), false);
});
