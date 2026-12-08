import { deepStrictEqual, strictEqual } from "node:assert";
import { foldersTo } from "./reveal.ts";

Deno.test("the folders to a file, outermost first", () => {
  deepStrictEqual(foldersTo("/p", "/p/a/b/c.ts"), ["/p/a", "/p/a/b"]);
  deepStrictEqual(foldersTo("/p", "/p/c.ts"), []);
});

Deno.test("nothing outside the project", () => {
  strictEqual(foldersTo("/p", "/project/c.ts"), undefined);
  strictEqual(foldersTo("/p", ""), undefined);
});
