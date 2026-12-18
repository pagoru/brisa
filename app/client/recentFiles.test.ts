import { filterRecent, firstChoice, moveRecent, recentFiles, rememberFile, renameRecent, withRecent } from "./recentFiles.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

/** Runs `test` with an empty local storage of its own. */
function stored(test: () => void) {
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  try {
    test();
  } finally {
    if (before) Object.defineProperty(globalThis, "localStorage", before);
  }
}

Deno.test("the last file opened comes first, once, and old ones drop out", () => {
  equal(withRecent(["b.ts", "a.ts"], "a.ts"), ["a.ts", "b.ts"]);
  const many = Array.from({ length: 50 }, (_, i) => `${i}.ts`);
  equal(withRecent(many, "new.ts").length, 50);
  equal(withRecent(many, "new.ts")[0], "new.ts");
});

Deno.test("each project keeps its own files, and files elsewhere are left out", () =>
  stored(() => {
    rememberFile("/p", "/p/src/a.ts");
    rememberFile("/p", "/p/b.ts");
    rememberFile("/p", "/home/me/settings.json");
    rememberFile("/p2", "/p2/c.ts");
    equal(recentFiles("/p"), ["b.ts", "src/a.ts"]);
    equal(recentFiles("/p2"), ["c.ts"]);
  }));

Deno.test("files follow renames, moves and a temporary project that is saved", () =>
  stored(() => {
    rememberFile("/p", "/p/src/a.ts");
    rememberFile("/p", "/p/srcs.ts");
    renameRecent("/p", "/p/src", "/p/lib");
    equal(recentFiles("/p"), ["srcs.ts", "lib/a.ts"]);
    moveRecent("/p", "/saved");
    equal(recentFiles("/saved"), ["srcs.ts", "lib/a.ts"]);
    equal(recentFiles("/p"), []);
  }));

Deno.test("typing filters and keeps the order of use", () => {
  const list = ["src/EditorCard.tsx", "docs/editor.md", "main.ts", "editor.ts"];
  equal(filterRecent(list, "editor").map((it) => it.path), ["src/EditorCard.tsx", "docs/editor.md", "editor.ts"]);
  equal(filterRecent(list, "").map((it) => it.path), list);
});

Deno.test("Enter goes back to the file before the current one", () => {
  equal(firstChoice(["now.ts", "before.ts"], "now.ts", ""), 1);
  equal(firstChoice(["now.ts", "before.ts"], "now.ts", "b"), 0);
  // Every editor closed: the last one is the one to go back to.
  equal(firstChoice(["last.ts", "before.ts"], "", ""), 0);
  equal(firstChoice(["now.ts"], "now.ts", ""), 0);
});
