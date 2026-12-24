import { bundle, link, placeOf, whereFailed, type Linked } from "./compile";
import { matchesGlob } from "./glob";
import { allows, hostAllowed, permissionWords, readManifest } from "./manifest";
import { createState, stateOf } from "./state";
import { equal, ok, throws } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { types } from "../../../plugin-api.mjs";

const given = (name: string) => ["react", "react/jsx-runtime", "@brisa/api"].includes(name);

/** Runs a bundle the way the window does, but from text. */
async function run(files: Record<string, string>, main = "src/main.tsx") {
  const { code, sources } = bundle(files, main, given);
  const url = `data:text/javascript,${encodeURIComponent(code)}`;
  const module = (await import(url)).default as Linked;
  const jsx = (type: string, props: unknown) => ({ type, props });
  return { ...link(module, (name) => (name === "react/jsx-runtime" ? { jsx, jsxs: jsx } : { __esModule: true, plugin: (start: unknown) => ({ start }) })), sources, code };
}

Deno.test("a plugin of several files becomes one module", async () => {
  const { exports, css } = await run({
    "src/main.tsx": `import { plugin } from "@brisa/api";\nimport { twice } from "./math";\nimport words from "../words.json";\nimport "./look.css";\ntype A = number;\nexport const n: A = twice(words.n);\nexport const view = <b title="x">{n}</b>;\nexport default plugin(() => {});`,
    "src/math.ts": `export const twice = (n: number): number => n * 2;`,
    "src/look.css": `.a { color: red }`,
    "words.json": `{ "n": 21 }`,
  });
  equal(exports.n, 42);
  equal(JSON.stringify(exports.view), `{"type":"b","props":{"title":"x","children":42}}`);
  equal(typeof (exports.default as { start: unknown }).start, "function");
  equal(css.join(), ".a { color: red }");
});

Deno.test("files may import each other", async () => {
  const { exports } = await run({
    "src/main.tsx": `import { b } from "./b";\nexport const a = () => 1;\nexport const sum = () => b();`,
    "src/b.ts": `import { a } from "./main";\nexport const b = () => a() + 1;`,
  });
  equal((exports.sum as () => number)(), 2);
});

Deno.test("an error says the file and the line", () => {
  throws(() => bundle({ "src/main.tsx": "const a = 1;\nconst b = (;\n" }, "src/main.tsx", given), /^Error: src\/main\.tsx:2:12 /);
  throws(() => bundle({ "src/main.tsx": `\nimport x from "./gone";\nx();` }, "src/main.tsx", given), /src\/main\.tsx:2:1 \.\/gone is not there/);
  throws(() => bundle({ "src/main.tsx": `import x from "lodash";\nx();` }, "src/main.tsx", given), /“lodash” is no package of Brisa/);
  throws(() => bundle({}, "src/main.tsx", given), /src\/main\.tsx is not there/);
  const { sources, code } = bundle({ "src/main.tsx": `const a = 1;\n\nthrow new Error("x" + a);`, "b.ts": "" }, "src/main.tsx", given);
  const line = code.split("\n").findIndex((it) => it.includes("throw")) + 1;
  equal(placeOf(sources, line, 7), "src/main.tsx:3:7");
  equal(placeOf(sources, 1, 1), undefined);
  const error = Object.assign(new Error("x1"), { stack: `Error: x1\n at brisa-plugin://localhost/a/12ab.js:${line}:7` });
  equal(whereFailed(error, "brisa-plugin://localhost/a/12ab.js", sources), "x1 (src/main.tsx:3:7)");
});

Deno.test("patterns", () => {
  const yes: [string, string][] = [["src/a.ts", "src/*.ts"], ["src/x/a.ts", "src/**/*.ts"], ["src/a.ts", "src/**/*.ts"], ["a/b.tsx", "**/*.{ts,tsx}"], ["a/b.ts", "*.ts"], ["Makefile", "Makefile"], ["a", "**"]];
  const no: [string, string][] = [["src/x/a.ts", "src/*.ts"], ["a.tsx", "*.ts"], ["xMakefile", "Makefile"], ["src/a.ts", "a/*.ts"]];
  for (const [path, pattern] of yes) ok(matchesGlob(path, pattern), `${pattern} ${path}`);
  for (const [path, pattern] of no) ok(!matchesGlob(path, pattern), `${pattern} ${path}`);
});

const good = { id: "a-b", name: "A", about: "What", version: "1.0.0", brisa: "1", main: "src/main.tsx" };

Deno.test("a manifest is read, and says what is wrong", () => {
  const read = (change: object, folder = "a-b") => readManifest(JSON.stringify({ ...good, ...change }), folder);
  equal(read({}).manifest?.start, "needed");
  equal(read({}).problems.length, 0);
  for (const change of [{ id: "A" }, { version: "1" }, { brisa: "2" }, { main: undefined }, { name: "" }, { permissions: { fly: true } }, { permissions: { files: "all" } }, { panels: [1] }]) {
    ok(read(change).problems.length, JSON.stringify(change));
  }
  ok(read({}, "other").problems[0].includes("folder"));
  ok(readManifest("{", "a").problems[0].startsWith("plugin.json"));
  ok(readManifest(undefined, "a").problems.length);
});

Deno.test("permissions", () => {
  ok(allows({ files: "write" }, "files", "read"));
  ok(!allows({ files: "read" }, "files", "write"));
  ok(!allows({}, "files"));
  ok(allows({ run: ["deno"] }, "run", "deno") && !allows({ run: ["deno"] }, "run", "sh"));
  ok(allows({ git: "write" }, "git") && !allows({ git: "read" }, "git", "write"));
  ok(hostAllowed("a.example.com", ["*.example.com"]) && !hostAllowed("example.com.evil.org", ["*.example.com", "example.com"]));
  ok(!hostAllowed("evilexample.com", ["*.example.com"]));
  equal(permissionWords({ files: "read", run: ["deno", "git"] }).join("; "), "Read the files of the project; Run deno, git");
});

Deno.test("a state tells who follows it, only of changes", () => {
  const it = createState(1), heard: number[] = [];
  const off = it.onChange((now) => heard.push(now));
  it.set(1);
  it.update((n) => n + 1);
  off();
  it.set(5);
  equal(heard.join(), "2");
  let value = "a", tell = () => {};
  const other = stateOf(() => value, (run) => ((tell = run), () => {}));
  other.onChange((now) => heard.push(now.length));
  tell();
  value = "abc";
  tell();
  equal(heard.join(), "2,3");
  throws(() => other.set("b"));
});

Deno.test("the types are those of the docs", () => {
  equal(readFileSync(new URL("../api/brisa.d.ts", import.meta.url), "utf8"), types(), "Run node app/plugin-api.mjs");
});
