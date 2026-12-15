import { cleanFolder, foldersOf, inFolder } from "./folder.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

Deno.test("keeps only paths inside the folder", () => {
  equal(inFolder("src/a.ts", "src"), true);
  equal(inFolder("src2/a.ts", "src"), false);
  equal(inFolder("src.ts", "src"), false);
  equal(inFolder("a.ts", ""), true);
});

Deno.test("cleans typed folders", () => {
  equal(cleanFolder(" /app/client/ "), "app/client");
  equal(cleanFolder("/"), "");
});

Deno.test("lists the folders of files", () => {
  equal(foldersOf(["a.ts", "app/b.ts", "app/client/c.ts", "docs/d.md"]), ["app", "docs", "app/client"]);
});
