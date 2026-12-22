import { cleanFolder, foldersOf, inFolder, readFolder, renameFolder } from "./folder.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

Deno.test("keeps only paths inside the folder", () => {
  equal(inFolder("src/a.ts", "src"), true);
  equal(inFolder("src2/a.ts", "src"), false);
  equal(inFolder("src.ts", "src"), false);
  equal(inFolder("a.ts", ""), true);
});

Deno.test("cleans typed folders", () => {
  equal(cleanFolder(" /app/client/ "), "app/client");
  equal(cleanFolder("/"), "");
});

Deno.test("lists the folders of files", () => {
  equal(foldersOf(["a.ts", "app/b.ts", "app/client/c.ts", "docs/d.md"]), ["app", "docs", "app/client"]);
});

Deno.test("the filter follows a renamed or moved folder", () => {
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage")!;
  // Object.keys lists what is stored, as in a browser.
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: new Proxy(storage, {
      ownKeys: () => [...kept.keys()],
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    }),
  });
  const hadWindow = "window" in globalThis;
  if (!hadWindow) Object.assign(globalThis, { window: globalThis });
  try {
    kept.set("brisa.searchFolder:/p", "apps/web/src");
    kept.set("brisa.searchFolder:/p2", "apps/web");
    renameFolder("/p/apps/web", "/p/apps/site");
    equal(readFolder("/p"), "apps/site/src");
    equal(readFolder("/p2"), "apps/web");
    renameFolder("/p/apps/si", "/p/apps/x");
    equal(readFolder("/p"), "apps/site/src");
    renameFolder("/p/apps/site/src", "/p/src");
    equal(readFolder("/p"), "src");
  } finally {
    Object.defineProperty(globalThis, "localStorage", before);
    if (!hadWindow) delete (globalThis as { window?: unknown }).window;
  }
});
