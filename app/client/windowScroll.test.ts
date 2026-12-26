/** The boxes that hold the whole window never scroll (docs/interface-style.md). */
import { deepStrictEqual as assertEquals } from "node:assert";

const FRAME = ["body", "#root", ".app"];

Deno.test("the window's own boxes are clipped, not hidden: a hidden one still scrolls to show a focused field", () => {
  const css = Deno.readTextFileSync(new URL("app.css", import.meta.url)).replace(/\/\*[\s\S]*?\*\//g, "");
  const last: Record<string, string> = {};
  for (const [, selectors, body] of css.matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
    const overflow = /(?:^|[;\s])overflow(?:-[xy])?:\s*([^;]+)/.exec(body)?.[1].trim();
    if (!overflow) continue;
    for (const box of FRAME) {
      // Also with a state in front, such as `html.round body`.
      if (selectors.split(",").some((it) => new RegExp(`(?:^|\\s)${box.replace(".", "\\.")}$`).test(it.trim()))) last[box] = overflow;
    }
  }
  assertEquals(last, { body: "clip", "#root": "clip", ".app": "clip" });
});
