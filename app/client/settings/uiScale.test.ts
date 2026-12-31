/** Every text outside the code follows `appearance.fontSize`, so none may have a size of its own. */
import { assertEquals } from "jsr:@std/assert";
import { sources } from "../sources.test-util.ts";

const CODE = /\.cm-|\.xterm|\.markdown-body|:root|\[data-theme/;

Deno.test("font sizes are scaled with --ui-scale", () => {
  const fixed: string[] = [];
  for (const file of sources()) {
    const text = Deno.readTextFileSync(file).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selector, body] of text.matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
      if (CODE.test(selector)) continue;
      for (const [line] of body.matchAll(/(?:^|[\s;])font(?:-size)?:[^;]*\dpx[^;]*/g)) {
        if (!/var\(--(ui|rail)-scale\)/.test(line)) fixed.push(`${file.pathname.split("/").pop()}: ${selector.trim()} ${line.trim()}`);
      }
    }
  }
  assertEquals(fixed, []);
});
