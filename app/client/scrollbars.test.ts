/** On Linux the standard scrollbar properties bring back scrollbars that show through menus (docs/scrollbars.md). */
import { deepStrictEqual as assertEquals } from "node:assert";

const here = new URL("./", import.meta.url);
const styled = /scrollbar-(?:color|width):(?!\s*(?:none|auto))|scrollbar(?:Color|Width):(?!\s*"(?:none|auto))/;

function* sources(folder: URL): Generator<URL> {
  for (const entry of Deno.readDirSync(folder)) {
    if (entry.isDirectory) yield* sources(new URL(`${entry.name}/`, folder));
    else if (/\.(css|tsx?)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) yield new URL(entry.name, folder);
  }
}

Deno.test("classes with a standard scrollbar style go back to Brisa's own on Linux", () => {
  const undone = Deno.readTextFileSync(new URL("scrollbars.css", here));
  const missing: string[] = [];
  for (const file of sources(here)) {
    const text = Deno.readTextFileSync(file).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selectors, body] of text.matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
      if (!styled.test(body)) continue;
      for (const [, name] of selectors.matchAll(/(\.[\w-]+)(?=\s*(?:,|"|$))/g)) if (!undone.includes(name)) missing.push(name);
    }
  }
  assertEquals(missing, []);
});
