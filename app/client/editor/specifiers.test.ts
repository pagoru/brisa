import { importName, join, parseJsonc, specifierAt, specifierRows } from "./specifiers.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
};

Deno.test("finds the specifier under the cursor", () => {
  const at = (text: string) => specifierAt(text.replace("|", ""), text.indexOf("|"));
  equal(at(`import {} from '|'`), { from: 16, to: 16, typed: "" });
  equal(at(`import { a } from "@shared/ut|il.ts";`)?.typed, "@shared/ut");
  equal(at(`import { a } from "@shared/ut|il.ts";`)?.to, 34);
  equal(at(`export * from "./a|"`)?.typed, "./a");
  equal(at(`import "./side|"`)?.typed, "./side");
  equal(at(`const m = await import("./m|")`)?.typed, "./m");
  equal(at(`const m = require('x|')`)?.typed, "x");
  equal(at(`const s = "from| here"`), null);
  equal(at(`const s = "./a|"`), null);
});

Deno.test("reads deno.jsonc", () => {
  equal(parseJsonc(`{ // c\n "imports": { "a/": "./a/", /* x */ "b": "jsr:@b/c@^1", }, }`), { imports: { "a/": "./a/", b: "jsr:@b/c@^1" } });
  equal(parseJsonc(`{"u": "http://x//y"}`), { u: "http://x//y" });
  equal(parseJsonc("nope"), null);
});

Deno.test("joins paths", () => {
  equal(join("/p/app/src", "../x/./y/"), "/p/app/x/y");
  equal(join("/p/a/b/c", "../../../../shared/src/"), "/shared/src");
});

const tree: Record<string, { name: string; dir: boolean }[]> = {
  "/p/app/src": [{ name: "a.ts", dir: false }, { name: "lib", dir: true }, { name: "x.css", dir: false }, { name: ".hidden.ts", dir: false }, { name: "node_modules", dir: true }],
  "/p/app/src/lib": [{ name: "b.tsx", dir: false }],
  "/p/app/src/system": [{ name: "s.ts", dir: false }, { name: "deep", dir: true }],
  "/p/app/src/system/deep": [{ name: "d.js", dir: false }],
  "/shared/src": [{ name: "util.ts", dir: false }, { name: "types", dir: true }],
  "/shared/src/types": [{ name: "t.ts", dir: false }],
};
const base = {
  fileDir: "/p/app/src",
  configDir: "/p/app",
  imports: { "system/": "./src/system/", "modules/": "./src/modules/", "@shared/": "../../shared/src/", "@std/cli": "jsr:@std/cli@^1.0.32", "@std/path": "jsr:@std/path@^1" },
  dependencies: ["react", "@types/node"],
  list: (dir: string) => (tree[dir] ? Promise.resolve(tree[dir]) : Promise.reject(new Error("missing"))),
};
const labels = async (typed: string, extra = {}) => (await specifierRows({ ...base, ...extra, typed })).rows.map((r) => r.label);

Deno.test("relative paths list files with extensions and folders", async () => {
  equal(await labels("./"), ["a.ts", "lib/"]);
  equal(await labels("./lib/"), ["b.tsx"]);
  equal(await labels("../src/lib/"), ["b.tsx"]);
  equal((await specifierRows({ ...base, typed: "./l" })).replace, 1);
  equal(await labels("./missing/"), []);
});

Deno.test("prefix aliases list their folder, also outside the project", async () => {
  equal(await labels("system/"), ["s.ts", "deep/"]);
  equal(await labels("system/deep/"), ["d.js"]);
  equal(await labels("@shared/"), ["util.ts", "types/"]);
  equal(await labels("@shared/types/"), ["t.ts"]);
});

Deno.test("aliases are offered by their start", async () => {
  equal(await labels(""), ["system/", "modules/", "@shared/", "@std/", "react", "@types/", "./", "../"]);
  equal(await labels("@s"), ["@shared/", "@std/"]);
  equal(await labels("@std/"), ["cli", "path"]);
  equal(await labels("sys"), ["system/"]);
  equal(await labels("re"), ["react"]);
  equal(await labels("@types/"), ["node"]);
});

Deno.test("files are named as the project imports them", async () => {
  equal(["a.ts", "b.tsx", "c.d.ts", "d.mts", "e.js", "f.json"].map((f) => importName(f, "none")), ["a", "b", "c", "d.mjs", "e", "f.json"]);
  equal(["a.ts", "b.tsx", "d.mts", "e.js"].map((f) => importName(f, "js")), ["a.js", "b.js", "d.mjs", "e.js"]);
  equal(importName("a.ts", "ts"), "a.ts");
  const more = { ending: "none" as const, rows: [], folders: [] };
  equal((await specifierRows({ ...base, more, typed: "./" })).rows, [{ label: "a", dir: false, detail: "a.ts" }, { label: "lib/", dir: true, detail: "folder" }]);
});

Deno.test("adds what the type service knows, each once", async () => {
  const more = { ending: "ts" as const, rows: [{ label: "react", dir: false, detail: "" }, { label: "extra", dir: false, detail: "" }], folders: ["/p/app/src/system/"] };
  equal(await labels("", { more, imports: {} }), ["react", "@types/", "extra", "s.ts", "deep/", "./", "../"]);
  equal(await labels("system/", { more: { ...more, rows: [] } }), ["s.ts", "deep/"]);
  equal(await labels("#", { imports: { "#lib/*": "./src/*" } }), []);
});
