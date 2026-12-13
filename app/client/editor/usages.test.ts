import ts from "typescript";
import { isDeclaration, renamePlan, usages } from "../../core/types/usages.ts";
import { applyEdits } from "./rename.ts";

function assert(ok: boolean, message = "assertion failed"): asserts ok {
  if (!ok) throw new Error(message);
}

const assertEquals = (found: unknown, expected: unknown) =>
  assert(JSON.stringify(found) === JSON.stringify(expected), `${JSON.stringify(found)} != ${JSON.stringify(expected)}`);

const files: Record<string, string> = {
  "/p/math.ts": `export function area(side: number) {\n  return side * side;\n}\nexport const unused = 1;\n`,
  "/p/barrel.ts": `export { area } from "./math.ts";\n`,
  "/p/main.ts":
    `import { area } from "./math.ts";\nimport { area as size } from "./barrel.ts";\narea(1);\nsize(2);\nconst shape = { area };\n`,
  "/p/other.ts": `function area() {}\narea();\nexport const text = "area";\n// area\n`,
};

function service(roots: string[]) {
  const options: ts.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    noEmit: true,
    noLib: true,
  };
  return ts.createLanguageService({
    getCompilationSettings: () => options,
    getScriptFileNames: () => roots,
    getScriptVersion: () => "1",
    getScriptSnapshot: (f) => (f in files ? ts.ScriptSnapshot.fromString(files[f]) : undefined),
    getCurrentDirectory: () => "/p",
    getDefaultLibFileName: () => "lib.d.ts",
    fileExists: (f) => f in files,
    readFile: (f) => files[f],
  });
}

const inProject = (file: string) => file.startsWith("/p/");
const at = (path: string, text: string, skip = 0) => files[path].indexOf(text) + skip;
// Two services, as two environments of one project: only the second one sees main.ts.
const own = service(["/p/math.ts"]);
const all = [own, service(Object.keys(files))];

const places = (found: { path: string; line: number; column: number }[]) =>
  found.map((s) => `${s.path.slice(3)}:${s.line}:${s.column}`);

Deno.test("usages follow imports, aliases and re-exports, never the name alone", () => {
  const found = usages(own, all, "/p/math.ts", at("/p/math.ts", "area"), inProject)!;
  assertEquals(places(found.usages), ["main.ts:3:0", "main.ts:4:0", "main.ts:5:16"]);
});

Deno.test("a symbol nobody uses has none", () => {
  assertEquals(usages(own, all, "/p/math.ts", at("/p/math.ts", "unused"), inProject)!.usages, []);
});

Deno.test("only the declaration asks for usages", () => {
  assert(isDeclaration(all[1], "/p/math.ts", at("/p/math.ts", "area")));
  assert(!isDeclaration(all[1], "/p/main.ts", at("/p/main.ts", "area(1)")));
  assert(!isDeclaration(all[1], "/p/main.ts", at("/p/main.ts", "{ area };", 2)));
});

function renamed(path: string, offset: number, to: string) {
  const plan = renamePlan(all[1], all, path, offset, inProject);
  assert("edits" in plan, JSON.stringify(plan));
  const changed = [...new Set(plan.edits.map((e) => e.path))];
  return Object.fromEntries(
    changed.map((file) => [file, applyEdits(files[file], plan.edits.filter((e) => e.path === file), plan.name, to)]),
  );
}

Deno.test("renaming from a usage renames the declaration and what imports it", () => {
  const result = renamed("/p/main.ts", at("/p/main.ts", "area(1)"), "surface");
  assertEquals(result["/p/math.ts"], files["/p/math.ts"].replace("area", "surface"));
  assert(result["/p/main.ts"].startsWith(`import { surface } from "./math.ts";`));
  assert(result["/p/main.ts"].includes("surface(1);\nsize(2);\nconst shape = { area: surface };"));
  assert(!("/p/other.ts" in result));
});

Deno.test("renaming a local alias leaves the original alone", () => {
  const result = renamed("/p/main.ts", at("/p/main.ts", "size(2)"), "big");
  assertEquals(Object.keys(result), ["/p/main.ts"]);
  assert(result["/p/main.ts"].includes("area as big"));
  assert(result["/p/main.ts"].includes("big(2)"));
});

Deno.test("an edit that no longer matches the file changes nothing", () => {
  const edit = { path: "/p/math.ts", line: 1, column: 0, length: 4, prefix: "", suffix: "", text: "" };
  let message = "";
  try {
    applyEdits("changed\r\n", [edit], "area", "x");
  } catch (e) {
    message = String(e);
  }
  assert(message.includes("changed"));
});

Deno.test("remembered usages drop only when a changed file can alter them", async () => {
  const { UsageCache } = await import("../../core/types/usageCache.ts");
  const cache = new UsageCache();
  const offset = at("/p/math.ts", "area");
  const stamps = (v: string) => new Map(Object.keys(files).map((f) => [f, v]));
  cache.update(stamps("1"), (f) => files[f]);
  const first = usages(own, all, "/p/math.ts", offset, inProject, cache)!;
  assert(cache.size === 1);
  // Answered from memory: the same object comes back.
  assert(usages(own, all, "/p/math.ts", offset, inProject, cache) === first);
  // A file that never mentions the name leaves it alone.
  files["/p/unrelated.ts"] = "export const x = 1;\n";
  cache.update(new Map([...stamps("1"), ["/p/unrelated.ts", "1"]]), (f) => files[f]);
  assert(cache.size === 1);
  // A new file that mentions it, or a changed file that had it, drops it.
  files["/p/new.ts"] = `import { area } from "./math.ts";\narea(3);\n`;
  cache.update(new Map([...stamps("1"), ["/p/new.ts", "1"]]), (f) => files[f]);
  assert(cache.size === 0);
  delete files["/p/new.ts"];
  delete files["/p/unrelated.ts"];
});
