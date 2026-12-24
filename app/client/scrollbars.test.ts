/** On Linux the standard scrollbar properties bring back scrollbars that show through menus (docs/scrollbars.md). */
import { deepStrictEqual as assertEquals } from "node:assert";
import { sources } from "./sources.test-util.ts";

const styled = /scrollbar-(?:color|width):(?!\s*(?:none|auto))|scrollbar(?:Color|Width):(?!\s*"(?:none|auto))/;

Deno.test("classes with a standard scrollbar style go back to Brisa's own on Linux", () => {
  const undone = Deno.readTextFileSync(new URL("scrollbars.css", import.meta.url));
  const missing: string[] = [];
  for (const file of sources(/\.(css|tsx?)$/)) {
    const text = Deno.readTextFileSync(file).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selectors, body] of text.matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
      if (!styled.test(body)) continue;
      for (const [, name] of selectors.matchAll(/(\.[\w-]+)(?=\s*(?:,|"|$))/g)) if (!undone.includes(name)) missing.push(name);
    }
  }
  assertEquals(missing, []);
});
