import { searchFiles } from "./search.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

const files = [
  "app/client/cards/EditorCard.tsx",
  "app/client/editor/setup.ts",
  "app/client/editor/completion.ts",
  "app/client/settings/store.ts",
  "app/client/sync/store.ts",
  "app/core/src/git/log.rs",
  "docs/editor.md",
];
const paths = (query: string) => searchFiles(files, query).map((found) => found.path);

Deno.test("finds names by their capitals and skipped letters", () => {
  equal(paths("EC")[0], "app/client/cards/EditorCard.tsx");
  equal(paths("edcard")[0], "app/client/cards/EditorCard.tsx");
  equal(paths("cmpl")[0], "app/client/editor/completion.ts");
});

Deno.test("prefers the file name over folders", () => {
  equal(paths("editor")[0], "docs/editor.md");
  equal(paths("setup")[0], "app/client/editor/setup.ts");
});

Deno.test("takes folders in the query", () => {
  equal(paths("sync/store")[0], "app/client/sync/store.ts");
  equal(paths("git log")[0], "app/core/src/git/log.rs");
});

Deno.test("marks the letters of the name and reads a line number", () => {
  const [found] = searchFiles(files, "setup:12:5");
  equal(found, { path: "app/client/editor/setup.ts", marks: [0, 1, 2, 3, 4], line: 12, column: 4 });
  equal(searchFiles(files, "setup:")[0].line, undefined);
});

Deno.test("leaves out what does not match", () => {
  equal(paths("zzz"), []);
  equal(searchFiles(files, "").length, files.length);
});
