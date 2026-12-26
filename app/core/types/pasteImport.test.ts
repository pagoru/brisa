import ts from "typescript";
import { addImport, copiedName, pasteEdit } from "./pasteImport.ts";

const FILES: Record<string, string> = {
  "/p/prices.ts": `const TAX_RATE = 0.21;
export const FREE_SHIPPING = 60;
export type Price = { net: number };
export default function priceOf(net: number) { return net * TAX_RATE; }
export class Cart { size = 0 }
function inner() {}
export { inner as outer };
export enum Speed { Slow, Fast }
export interface Item { name: string }
`,
  "/p/uses.ts": `import { FREE_SHIPPING } from "./prices.ts";
import { addDays } from "dates";
import { readFileSync } from "node:fs";
export const free = FREE_SHIPPING; addDays(1); readFileSync("x");
const box = { FREE_SHIPPING };
`,
  "/p/node_modules/dates/index.d.ts": `export { addDays } from "./addDays";\n`,
  "/p/node_modules/dates/addDays.d.ts": `export declare function addDays(n: number): Date;\nexport declare function internal(): void;\n`,
  "/p/fs.d.ts": `declare module "node:fs" { export function readFileSync(path: string): string; }\n`,
  "/p/broken.ts": `function open() {
  if (true) {
}
export const LIMIT = 5;
export type Broken = { a: 1 };
const hidden = 1;
`,
  "/p/main.ts": "",
};

/** A host over the files above; `main` is the text of /p/main.ts. */
function hostWith(main: string): ts.LanguageServiceHost {
  const files = { ...FILES, "/p/main.ts": main };
  const resolve = (spec: string) => spec === "dates" ? "/p/node_modules/dates/index.d.ts" : spec === "./addDays" ? "/p/node_modules/dates/addDays.d.ts" : undefined;
  return {
    getCompilationSettings: () => ({ allowImportingTsExtensions: true, moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, isolatedModules: true, noEmit: true, noLib: true }),
    getScriptFileNames: () => Object.keys(files),
    getScriptVersion: () => "1",
    getScriptSnapshot: (f) => (f in files ? ts.ScriptSnapshot.fromString(files[f as keyof typeof files]) : undefined),
    getCurrentDirectory: () => "/p",
    getDefaultLibFileName: () => "lib.d.ts",
    fileExists: (f) => f in files,
    readFile: (f) => files[f as keyof typeof files],
    resolveModuleNameLiterals: (literals) =>
      literals.map(({ text }) => {
        const file = resolve(text) ?? (text.startsWith("./") ? `/p/${text.slice(2)}` : undefined);
        return { resolvedModule: file && file in files ? { resolvedFileName: file, extension: file.endsWith(".d.ts") ? ".d.ts" as ts.Extension : ".ts" as ts.Extension } : undefined };
      }),
  };
}
const serviceWith = (main: string) => ts.createLanguageService(hostWith(main));

const equal = (found: unknown, wanted: unknown) => {
  if (JSON.stringify(found) !== JSON.stringify(wanted)) throw new Error(`${JSON.stringify(found)}\n!= ${JSON.stringify(wanted)}`);
};

/** Copies `text` at its first place after `after`. */
const copy = (path: string, text: string, after = "") => {
  const at = FILES[path].indexOf(text, FILES[path].indexOf(after));
  return copiedName(serviceWith(""), path, at, at + text.length);
};

/** The file after the import of the name pasted at `|`. Null when nothing is added. */
function paste(main: string, copied: ReturnType<typeof copy>) {
  if (!copied) throw new Error("Nothing copied");
  const text = main.replace("|", copied.name);
  const host = hostWith(text);
  const edits = pasteEdit(ts.createLanguageService(host), "/p/main.ts", main.indexOf("|") + copied.name.length, copied, {
    resolve: (spec) => spec === "dates" ? "/p/node_modules/dates/index.d.ts" : undefined,
    libraries: () => [{ spec: "dates", file: "/p/node_modules/dates/index.d.ts" }],
    inProject: (file) => !file.includes("node_modules"),
    host,
    aliased: (insert) => insert,
  });
  return edits && edits.toSorted((a, b) => b.from - a.from).reduce((t, e) => t.slice(0, e.from) + e.insert + t.slice(e.to), text);
}

Deno.test("only one whole exported name counts", () => {
  equal(copy("/p/prices.ts", "FREE_SHIPPING"), { name: "FREE_SHIPPING", file: "/p/prices.ts" });
  equal(copy("/p/prices.ts", "Price"), { name: "Price", file: "/p/prices.ts" });
  equal(copy("/p/prices.ts", "priceOf"), { name: "priceOf", file: "/p/prices.ts" });
  equal(copy("/p/prices.ts", "TAX_RATE"), null);
  equal(copy("/p/prices.ts", "FREE"), null);
  equal(copy("/p/prices.ts", "const FREE_SHIPPING ="), null);
  // A member, and a name that is exported as another one.
  equal(copy("/p/prices.ts", "size"), null);
  equal(copy("/p/prices.ts", "inner"), null);
});

Deno.test("a name is followed to where it is exported", () => {
  equal(copy("/p/uses.ts", "FREE_SHIPPING", "free ="), { name: "FREE_SHIPPING", file: "/p/prices.ts" });
  equal(copy("/p/uses.ts", "FREE_SHIPPING", "box"), { name: "FREE_SHIPPING", file: "/p/prices.ts" });
  equal(copy("/p/uses.ts", "addDays", "free"), { name: "addDays", file: "/p/node_modules/dates/addDays.d.ts", spec: "dates" });
  equal(copy("/p/uses.ts", "readFileSync", "free"), { name: "readFileSync", file: "/p/fs.d.ts", spec: "node:fs" });
});

Deno.test("the import is added", () => {
  const free = copy("/p/prices.ts", "FREE_SHIPPING");
  equal(paste("const a = |;\n", free), `import { FREE_SHIPPING } from "./prices.ts";\n\nconst a = FREE_SHIPPING;\n`);
  equal(paste(`import { free } from "./uses.ts";\nfree + |;\n`, free), `import { free } from "./uses.ts";\nimport { FREE_SHIPPING } from "./prices.ts";\nfree + FREE_SHIPPING;\n`);
  equal(paste(`import { Cart } from "./prices.ts";\nnew Cart(|);\n`, free), `import { Cart, FREE_SHIPPING } from "./prices.ts";\nnew Cart(FREE_SHIPPING);\n`);
  equal(paste("let p: |;\n", copy("/p/prices.ts", "Price")), `import { type Price } from "./prices.ts";\n\nlet p: Price;\n`);
  equal(paste("|(1);\n", copy("/p/prices.ts", "priceOf")), `import priceOf from "./prices.ts";\n\npriceOf(1);\n`);
});

Deno.test("every kind of name is imported, wherever it lands", () => {
  const kinds = { FREE_SHIPPING: "FREE_SHIPPING", Cart: "Cart", Speed: "Speed", Price: "type Price", Item: "type Item" };
  for (const [name, word] of Object.entries(kinds)) {
    for (const main of ["|\n", "const a = |;\n", "const a = [|];\n", "let a: |;\n", "let a: |[] = [];\n", "f<|>();\n", "const a = { b: | };\n", "f(|);\n"]) {
      equal(paste(main, copy("/p/prices.ts", name)), `import { ${word} } from "./prices.ts";\n\n${main.replace("|", name)}`);
    }
  }
});

Deno.test("syntax errors do not get in the way", () => {
  const item = copy("/p/prices.ts", "Item");
  // In the file that is pasted in.
  equal(paste("const a = {\nlet b: |;\n", item), `import { type Item } from "./prices.ts";\n\nconst a = {\nlet b: Item;\n`);
  equal(paste("function f() {\n  const x = ;\n  |\n", item), `import { type Item } from "./prices.ts";\n\nfunction f() {\n  const x = ;\n  Item\n`);
  equal(paste(`import { a } from "a";\nimport { b } from ;\nlet c: |;\n`, item)?.split("\n")[1], `import { type Item } from "./prices.ts";`);
  // In the file that exports the name.
  equal(paste("let a: |;\n", copy("/p/broken.ts", "Broken")), `import { type Broken } from "./broken.ts";\n\nlet a: Broken;\n`);
  equal(paste("|;\n", copy("/p/broken.ts", "LIMIT")), `import { LIMIT } from "./broken.ts";\n\nLIMIT;\n`);
  equal(copy("/p/broken.ts", "hidden"), null);
});

Deno.test("a library name comes from the package", () => {
  equal(paste("|(1);\n", copy("/p/node_modules/dates/addDays.d.ts", "addDays")), `import { addDays } from "dates";\n\naddDays(1);\n`);
  equal(paste(`|("x");\n`, copy("/p/fs.d.ts", "readFileSync")), `import { readFileSync } from "node:fs";\n\nreadFileSync("x");\n`);
  // Exported by a file of the library, not by its entry: that file, where the package lets it be imported.
  equal(paste("|();\n", copy("/p/node_modules/dates/addDays.d.ts", "internal")), `import { internal } from "dates/addDays";\n\ninternal();\n`);
});

Deno.test("nothing is added where the name is no use of it", () => {
  const free = copy("/p/prices.ts", "FREE_SHIPPING");
  for (const main of [
    `import { FREE_SHIPPING } from "./prices.ts";\nconst a = |;`,
    "const FREE_SHIPPING = 1; const a = |;",
    "function f(FREE_SHIPPING: number) { return |; }",
    "const | = 1;",
    `const a = "|";`,
    "// |",
    "const a = b.|;",
    "const a = { |: 1 };",
    "const a = my|;",
    `import { | } from "./prices.ts";`,
  ]) equal(paste(main, free), null);
});

Deno.test("an import keeps the style of the file", () => {
  const add = (text: string, kind: "value" | "type" | "default" = "value") => {
    const [{ from, to, insert }] = addImport(ts.createSourceFile("a.ts", text, ts.ScriptTarget.ESNext, true), "m", "x", kind);
    return text.slice(0, from) + insert + text.slice(to);
  };
  equal(add("import a from 'b'\n"), "import a from 'b'\nimport { x } from 'm'\n");
  equal(add(`import {\n  a,\n  b,\n} from "m";\n`), `import {\n  a,\n  b,\n  x,\n} from "m";\n`);
  equal(add(`import a from "m";\n`), `import a, { x } from "m";\n`);
  equal(add(`import { a } from "m";\n`, "default"), `import x, { a } from "m";\n`);
  equal(add(`import type { A } from "m";\n`), `import type { A } from "m";\nimport { x } from "m";\n`);
  equal(add(`import type { A } from "m";\n`, "type"), `import type { A, x } from "m";\n`);
  equal(add(`import * as m from "m";\n`), `import * as m from "m";\nimport { x } from "m";\n`);
  equal(add(`#!/usr/bin/env node\nrun();\n`), `#!/usr/bin/env node\nimport { x } from "m";\nrun();\n`);
  equal(add(`"use client";\n\nrun();\n`), `"use client";\n\nimport { x } from "m";\n\nrun();\n`);
  equal(add(`/** The app. */\n\nrun();\n`), `/** The app. */\n\nimport { x } from "m";\n\nrun();\n`);
});
