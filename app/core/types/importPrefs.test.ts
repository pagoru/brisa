import ts from "typescript";
import { IMPORTS } from "./importPrefs.ts";

const files: Record<string, string> = {
  "/p/a.ts": "export const foo = 1;",
  "/p/b.js": "export const bar = 2;",
  "/p/c.tsx": "export const baz = 3;",
  "/p/d/index.ts": "export const idx = 4;",
  "/p/main.ts": "foo;bar;baz;idx;",
};

const service = ts.createLanguageService({
  getCompilationSettings: () => ({
    allowJs: true,
    allowImportingTsExtensions: true,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ESNext,
    noEmit: true,
    noLib: true,
  }),
  getScriptFileNames: () => Object.keys(files),
  getScriptVersion: () => "1",
  getScriptSnapshot: (f) => (f in files ? ts.ScriptSnapshot.fromString(files[f]) : undefined),
  getCurrentDirectory: () => "/p",
  getDefaultLibFileName: () => "lib.d.ts",
  fileExists: (f) => f in files,
  readFile: (f) => files[f],
});

function importLine(name: string) {
  const at = files["/p/main.ts"].indexOf(name) + name.length;
  const entry = service.getCompletionsAtPosition("/p/main.ts", at, IMPORTS)?.entries
    .find((e) => e.name === name && e.source);
  const details = service.getCompletionEntryDetails("/p/main.ts", at, name, {}, entry?.source, IMPORTS, entry?.data);
  return details?.codeActions?.[0].changes[0].textChanges[0].newText.trim();
}

Deno.test("auto-import paths keep the file extension", () => {
  const expected: Record<string, string> = {
    foo: `import { foo } from "./a.ts";`,
    bar: `import { bar } from "./b.js";`,
    baz: `import { baz } from "./c.tsx";`,
    idx: `import { idx } from "./d/index.ts";`,
  };
  for (const [name, line] of Object.entries(expected)) {
    const found = importLine(name);
    if (found !== line) throw new Error(`${found} != ${line}`);
  }
});
