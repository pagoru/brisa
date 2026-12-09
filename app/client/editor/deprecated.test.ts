/** Which names get struck through: declarations and uses of anything tagged `@deprecated`. */
import ts from "typescript";
import { deprecated } from "../../core/types/deprecated.ts";

function struck(code: string, extra: Record<string, string> = {}) {
  const files: Record<string, string> = { "/a.ts": code, "/lib.d.ts": "", ...extra };
  const service = ts.createLanguageService({
    getCompilationSettings: () => ({ noLib: true }),
    getScriptFileNames: () => Object.keys(files),
    getScriptVersion: () => "1",
    getScriptSnapshot: (f) => (f in files ? ts.ScriptSnapshot.fromString(files[f]) : undefined),
    getCurrentDirectory: () => "/",
    getDefaultLibFileName: () => "/lib.d.ts",
    fileExists: (f) => f in files,
    readFile: (f) => files[f],
  });
  return deprecated(service, "/a.ts").map(({ from, to }) => `${code.slice(from, to)}@${from}`);
}

const names = (found: string[]) => found.map((one) => one.split("@")[0]);

function expect(found: string[], expected: string[]) {
  if (JSON.stringify(names(found)) !== JSON.stringify(expected)) {
    throw new Error(`expected ${expected} but got ${found}`);
  }
}

Deno.test("const, function, class and type: declaration and uses", () => {
  const code = `/** @deprecated */ const old = 1;
/** @deprecated use other */ function gone() {}
/** @deprecated */ class Old {}
/** @deprecated */ type Legacy = string;
/** fine */ const fresh = 2;
old; gone(); new Old(); let x: Legacy = ""; fresh;`;
  expect(struck(code), ["old", "gone", "Old", "Legacy", "old", "gone", "Old", "Legacy"]);
});

Deno.test("methods and properties", () => {
  const code = `class A {
  /** @deprecated */ run() {}
  /** @deprecated */ value = 1;
  ok() {}
}
const a = new A(); a.run(); a.value; a.ok();`;
  expect(struck(code), ["run", "value", "run", "value"]);
});

Deno.test("imports and their uses", () => {
  const code = `import { old, fresh } from "./b";
old(); fresh();`;
  const found = struck(code, { "/b.ts": `/** @deprecated */ export function old() {}\nexport function fresh() {}` });
  expect(found, ["old", "old"]);
});

Deno.test("nothing deprecated", () => {
  expect(struck(`const a = 1; a;`), []);
});

Deno.test("ranges are clamped to the text and sorted", async () => {
  const { strikeRanges } = await import("./deprecatedStrike.ts");
  const found = strikeRanges([{ from: 8, to: 20 }, { from: 2, to: 4 }, { from: 30, to: 40 }, { from: -3, to: 0 }], 10);
  if (JSON.stringify(found) !== JSON.stringify([{ from: 2, to: 4 }, { from: 8, to: 10 }])) {
    throw new Error(JSON.stringify(found));
  }
});
