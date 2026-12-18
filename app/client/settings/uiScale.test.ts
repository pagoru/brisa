/** Every text outside the code follows `appearance.fontSize`, so none may have a size of its own. */
import { assertEquals } from "jsr:@std/assert";

const CODE = /\.cm-|\.xterm|\.markdown-body|:root|\[data-theme/;

function* stylesheets(folder: URL): Generator<URL> {
  for (const entry of Deno.readDirSync(folder)) {
    if (entry.isDirectory) yield* stylesheets(new URL(`${entry.name}/`, folder));
    else if (entry.name.endsWith(".css")) yield new URL(entry.name, folder);
  }
}

Deno.test("font sizes are scaled with --ui-scale", () => {
  const fixed: string[] = [];
  for (const file of stylesheets(new URL("../", import.meta.url))) {
    const text = Deno.readTextFileSync(file).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selector, body] of text.matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
      if (CODE.test(selector)) continue;
      for (const [line] of body.matchAll(/(?:^|[\s;])font(?:-size)?:[^;]*\dpx[^;]*/g)) {
        if (!line.includes("var(--ui-scale)")) fixed.push(`${file.pathname.split("/").pop()}: ${selector.trim()} ${line.trim()}`);
      }
    }
  }
  assertEquals(fixed, []);
});
