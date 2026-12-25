import { missingFor, isRevision, plainPath, programIn, whereIs } from "./may";
import { deepEqual, equal, ok } from "node:assert/strict";

Deno.test("a file is in the project, in what the plugin keeps, in .git or elsewhere", () => {
  const at = (path: string) => whereIs(path, { root: "/home/a/shop", own: "/home/a/.data/plugin-data/mine" });
  for (const path of ["/home/a/shop", "/home/a/shop/src/a.ts", "/home/a/shop/src/../b", "/home/a/shop/.github/x.yml", "/home/a/shop/.gitignore"]) equal(at(path), "project", path);
  for (const path of ["/home/a/shop/..", "/home/a/shop/../b", "/home/a/shop2/a", "/home/a", "/etc/hosts", "/../x"]) equal(at(path), "outside", path);
  for (const path of ["/home/a/shop/.git/config", "/home/a/shop/lib/.GIT/hooks", "/home/a/shop/.git", "/home/a/shop/git~1/config", "/home/a/shop/.git. /x"]) equal(at(path), "git", path);
  equal(at("/home/a/.data/plugin-data/mine/x.json"), "own");
  equal(at("/home/a/.data/plugin-data/mine/../other/x.json"), "outside");
  equal(whereIs("c:/shop/a", { root: "C:/shop" }), "outside");
  equal(whereIs("C:\\shop\\a", { root: "C:/shop" }), "project");
});

Deno.test("what a file still needs", () => {
  equal(missingFor({}, "own", "write"), undefined);
  deepEqual(missingFor({}, "project", "read"), ["files", "read"]);
  deepEqual(missingFor({ files: "read" }, "project", "write"), ["files", "write"]);
  deepEqual(missingFor({ files: "write" }, "outside", "read"), ["files", "anywhere"]);
  deepEqual(missingFor({ files: "write" }, "git", "read"), ["git", "read"]);
  deepEqual(missingFor({ files: "write", git: "write" }, "git", "write"), ["files", "anywhere"]);
  equal(missingFor({ files: "write", git: "read" }, "git", "read"), undefined);
  equal(missingFor({ files: "anywhere" }, "git", "write"), undefined);
});

Deno.test("the program of a command line", () => {
  equal(programIn(" deno task dev --port=3000 'a b' "), "deno");
  for (const line of ["", "deno; x", "deno && x", "deno | x", "deno\nx", "deno $(x)", "deno `x`", "deno > a", "deno <(x)", "deno %X%", "deno !x", "deno \u0003x"]) equal(programIn(line), "any", line);
  equal(programIn("A=1 deno"), "A=1");
});

Deno.test("names for git are no options", () => {
  for (const name of ["main", "HEAD~2", "v1.0", "HEAD@{2 days ago}", "a..b"]) ok(isRevision(name), name);
  for (const name of ["", "--output=x", "-O", "a\nb", undefined]) ok(!isRevision(name), String(name));
});

Deno.test("paths stay in the project", () => {
  equal(plainPath("src/../a//b"), "a/b");
  equal(plainPath("a/../../b"), undefined);
});
