import { deepStrictEqual as same, strictEqual as equal } from "node:assert";
import { asText, buildTree, countFiles, formatSize, isArchive, openAtFirst, type Node } from "./tree";

const item = (index: number, name: string, size = 0, dir = false) => ({ index, name, size, dir });

const outline = (node: Node): unknown => node.item ? node.name : [node.name, node.size, ...node.children.map(outline)];

Deno.test("folders come from the paths, first and with the size of their files", () => {
  const tree = buildTree([
    item(0, "z.txt", 1),
    item(1, "src/deep/a.ts", 20),
    item(2, "src/b.ts", 300),
    item(3, "empty/", 0, true),
    item(4, "src/", 0, true),
  ]);
  same(outline(tree), ["", 321, ["empty", 0], ["src", 320, ["deep", 20, "a.ts"], "b.ts"], "z.txt"]);
  equal(countFiles(tree), 3);
});

Deno.test("`./` prefixes are dropped and a repeated name stays listed twice", () => {
  const tree = buildTree([item(0, "./", 0, true), item(1, "./a"), item(2, "./a")]);
  same(tree.children.map((child) => [child.name, child.key]), [["a", "1"], ["a", "2"]]);
});

Deno.test("a single folder opens by itself, down to where there is a choice", () => {
  same(openAtFirst(buildTree([item(0, "package/lib/a.js"), item(1, "package/lib/b.js")])), ["package/", "package/lib/"]);
  same(openAtFirst(buildTree([item(0, "a/x"), item(1, "b")])), []);
});

Deno.test("which files are archives, sizes and text", () => {
  for (const name of ["a.zip", "A.JAR", "x.tar.gz", "x.tgz", "x.tar"]) equal(isArchive(name), true, name);
  for (const name of ["a.gz", "zip", "a.zip.md", "a.rar"]) equal(isArchive(name), false, name);
  same([0, 999, 1500, 25_000, 999_600, 3_200_000].map(formatSize), ["0 B", "999 B", "1.5 kB", "25 kB", "1.0 MB", "3.2 MB"]);
  const bytes = (...all: number[]) => new Uint8Array(all).buffer;
  equal(asText(bytes(104, 105)), "hi");
  equal(asText(bytes(104, 0)), null);
  equal(asText(bytes(0xff, 0xfe)), null);
});
