import { EditorState } from "@codemirror/state";
import { setDiagnostics } from "@codemirror/lint";
import { importedNames, installFix, missingAt, packageOf } from "./missing.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
};

/** The state of a file whose imports of `missing` have TypeScript's error. */
function file(doc: string, ...missing: string[]) {
  const state = EditorState.create({ doc });
  const errors = missing.map((name) => {
    const from = doc.indexOf(`"${name}"`);
    return { from, to: from + name.length + 2, severity: "error" as const, message: `Cannot find module '${name}' or its corresponding type declarations.` };
  });
  return state.update(setDiagnostics(state, errors)).state;
}

Deno.test("the package of a specifier, and none for what cannot be installed", () => {
  equal(packageOf("@std/fs/walk"), "@std/fs");
  equal(packageOf("date-fns/locale/es"), "date-fns");
  for (const other of ["./a", "../a", "@/a", "~/a", "#a", "node:fs", "npm:zod", "https://x.com/a.ts", "@std", ""]) equal(packageOf(other), null);
});

Deno.test("the names as the library exports them", () => {
  equal(importedNames("import a, { b as c, type D } from "), ["b", "D"]);
  equal(importedNames("import * as x from "), []);
});

Deno.test("the missing import is found from anywhere in its statement", () => {
  const doc = 'import { join } from "@std/path";\nimport {\n  walk,\n} from "@std/fs";\nconst a = 1;\n';
  const state = file(doc, "@std/fs");
  const at = (text: string) => missingAt(state, doc.indexOf(text) + 1)?.specifier;
  equal([at("walk"), at("std/fs"), at("import {\n")], ["@std/fs", "@std/fs", "@std/fs"]);
  equal([at("join"), at("std/path"), at("const")], [undefined, undefined, undefined]);
  equal(missingAt(state, doc.indexOf("walk"))?.names, ["walk"]);
});

Deno.test("a missing file of the project is not a library", () => {
  const doc = 'import a from "./a.ts";';
  equal(missingAt(file(doc, "./a.ts"), 5), null);
  equal(installFix("Cannot find module './a.ts' or its corresponding type declarations."), undefined);
  equal(installFix("Cannot find module 'date-fns/locale'.")?.[0].name, "Install date-fns…");
  equal(installFix("Cannot find name 'a'."), undefined);
});
