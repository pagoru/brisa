import ts from "typescript";
import { exportedNames, isEntry, unusedExports } from "../../core/types/unusedExports.ts";
import { diagnose } from "../../core/types/problems.ts";

const assertEquals = (found: unknown, expected: unknown) => {
  if (JSON.stringify(found) !== JSON.stringify(expected)) throw new Error(`${JSON.stringify(found)} != ${JSON.stringify(expected)}`);
};

const files: Record<string, string> = {
  "/p/request.ts": `export const mainPostRequest = 1;\nexport const used = 2;\nexport type Props = { a: number };\nexport function run(p: Props) { return p; }\nconst kept = 3;\nconst dropped = 4;\nexport { kept as renamed, dropped };\nexport default function main() {}\n`,
  "/p/barrel.ts": `export { mainPostRequest } from "./request.ts";\n`,
  "/p/app.ts": `import { mainPostRequest } from "./request.ts";\nimport { renamed, run, used } from "./request.ts";\nrun({ a: used + renamed });\n`,
  "/p/routes/index.ts": `export const handler = {};\nexport const extra = 1;\nexport default function Page() {}\n`,
  "/p/locals.ts": `export {};\nconst top = 1;\nfunction helper() {}\nfunction f(param: number) {\n  const inner = 2;\n}\nf(1);\n`,
};

const options: ts.CompilerOptions = {
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowImportingTsExtensions: true,
  noEmit: true,
  noLib: true,
};
const service = ts.createLanguageService({
  getCompilationSettings: () => options,
  getScriptFileNames: () => Object.keys(files),
  getScriptVersion: () => "1",
  getScriptSnapshot: (f) => (f in files ? ts.ScriptSnapshot.fromString(files[f]) : undefined),
  getCurrentDirectory: () => "/p",
  getDefaultLibFileName: () => "lib.d.ts",
  fileExists: (f) => f in files,
  readFile: (f) => files[f],
});

const unused = (path: string) =>
  unusedExports(service, [service], path, (f) => f.startsWith("/p/")).map((d) => files[path].slice(d.from, d.to));

Deno.test("exports that are only imported or passed on are unused", () => {
  assertEquals(unused("/p/request.ts"), ["mainPostRequest", "main", "dropped"]);
});

Deno.test("names a framework reads by convention are left alone", () => {
  assertEquals(unused("/p/routes/index.ts"), ["extra"]);
});

Deno.test("what a file passes along is not its own export", () => {
  assertEquals(exportedNames(service.getProgram()!.getSourceFile("/p/barrel.ts")!), []);
});

Deno.test("the entry points of a package are used from outside", () => {
  const read = (path: string) => (path === "/p/deno.json" ? `{ "exports": { ".": "./mod.ts" } }` : undefined);
  assertEquals([isEntry("/p", "/p/mod.ts", read), isEntry("/p", "/p/vite.config.ts", read), isEntry("/p", "/p/other.ts", read)], [true, true, false]);
});

Deno.test("unused local names are reported by the normal check", () => {
  const names = diagnose(service, "/p/locals.ts").filter((d) => d.code === 6133).map((d) => files["/p/locals.ts"].slice(d.from, d.to));
  assertEquals(names.sort(), ["helper", "inner", "param", "top"]);
});
