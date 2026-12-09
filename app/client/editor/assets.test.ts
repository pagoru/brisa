/** Imports of styles and assets: typed by the built-in declarations, never reported, and click-through opens the file. */
import ts from "typescript";
import { AMBIENT, assetAt, assetFile, hasViteTypes } from "../../core/types/assets.ts";
import { diagnose } from "../../core/types/problems.ts";

function assert(ok: boolean, message = "assertion failed"): asserts ok {
  if (!ok) throw new Error(message);
}

const options: ts.CompilerOptions = {
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  noEmit: true,
  noLib: true,
  strict: true,
};

function messages(code: string, ambient = true) {
  const files: Record<string, string> = { "/p/a.ts": code, "/p/lib.d.ts": "interface Array<T> {}", ...(ambient ? { "/p/assets.d.ts": AMBIENT } : {}) };
  const service = ts.createLanguageService({
    getCompilationSettings: () => options,
    getScriptFileNames: () => Object.keys(files),
    getScriptVersion: () => "1",
    getScriptSnapshot: (f) => (f in files ? ts.ScriptSnapshot.fromString(files[f]) : undefined),
    getCurrentDirectory: () => "/p",
    getDefaultLibFileName: () => "/p/lib.d.ts",
    fileExists: (f) => f in files,
    readFile: (f) => files[f],
  });
  return diagnose(service, "/p/a.ts").filter((d) => d.error).map((d) => d.message);
}

Deno.test("module styles have class names as strings", () => {
  for (const ext of ["css", "scss", "sass", "less", "styl"]) {
    assert(messages(`import styles from "./footer.module.${ext}";\nexport const c: string = styles.footer;`).length === 0, ext);
  }
});

Deno.test("plain styles are imported for effect or as text", () => {
  assert(messages(`import "./app.scss";\nimport "./app.css";\nimport css from "./a.less";\nexport const c: string = css;`).length === 0);
});

Deno.test("images, fonts and query suffixes give a URL or text", () => {
  const code = ["./a.svg", "./a.png", "./a.jpg", "./a.webp", "./a.woff2", "./a.svg?url", "./a.svg?raw", "./a.css?inline"]
    .map((spec, i) => `import v${i} from "${spec}";\nexport const s${i}: string = v${i};`).join("\n");
  assert(messages(code).length === 0);
});

Deno.test("a real typo is still an error", () => {
  assert(messages(`import x from "./missing";\nexport const n: number = x;`).length > 0);
  assert(messages(`import styles from "./a.module.scss";\nexport const n: number = styles.a;`).length > 0);
});

Deno.test("without the built-in declarations the import fails", () => {
  assert(messages(`import styles from "./footer.module.scss";\nstyles;`, false).length > 0);
});

Deno.test("projects with Vite's types keep them", () => {
  const read = (f: string) => ({ "/p/vite-env.d.ts": `/// <reference types="vite/client" />` })[f];
  assert(hasViteTypes({ types: ["vite/client"] }, [], () => undefined));
  assert(hasViteTypes({}, ["/p/vite-env.d.ts"], read));
  assert(!hasViteTypes({}, ["/p/other.d.ts"], read));
  assert(!hasViteTypes({ types: [] }, [], () => undefined));
});

Deno.test("click-through finds the imported file", () => {
  const source = `import styles from "./footer.module.scss";\nimport { x } from "./code";\n`;
  const exists = (f: string) => f === "/p/src/footer.module.scss";
  assert(assetAt(source, source.indexOf("footer") + 2) === "./footer.module.scss");
  assert(assetAt(source, source.indexOf("code")) === undefined);
  assert(assetFile("./footer.module.scss", "/p/src/main.tsx", exists) === "/p/src/footer.module.scss");
  assert(assetFile("./gone.scss", "/p/src/main.tsx", exists) === undefined);
  assert(assetFile("./footer.module.scss?inline", "/p/src/main.tsx", exists) === "/p/src/footer.module.scss");
});
