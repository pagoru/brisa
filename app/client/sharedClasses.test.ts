/** A class that fills its card (`height: 100%`) also fills Settings or a dialog that reuses its name, unless it gets a height there. */
import { deepStrictEqual as assertEquals } from "node:assert";

function* stylesheets(folder: URL): Generator<URL> {
  for (const entry of Deno.readDirSync(folder)) {
    if (entry.isDirectory) yield* stylesheets(new URL(`${entry.name}/`, folder));
    else if (entry.name.endsWith(".css")) yield new URL(entry.name, folder);
  }
}

Deno.test("classes that fill a card get their own height in Settings and dialogs", () => {
  const rules: { selector: string; body: string }[] = [];
  for (const file of stylesheets(new URL("./", import.meta.url))) {
    const text = Deno.readTextFileSync(file).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selectors, body] of text.matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
      for (const selector of selectors.split(",")) rules.push({ selector: selector.trim(), body });
    }
  }
  const height = /(?:^|[\s;])height:/;
  const filling = new Set(
    rules.filter(({ selector, body }) => /^\.[\w-]+$/.test(selector) && /(?:^|[\s;])height:\s*100%/.test(body)).map(({ selector }) => selector),
  );
  const reused = new Map<string, boolean>();
  for (const { selector, body } of rules) {
    const name = selector.match(/^\.(?:settings|new-project|dialog)(?: \.[\w-]+)* (\.[\w-]+)$/)?.[1];
    if (name && filling.has(name)) reused.set(selector, reused.get(selector) || height.test(body));
  }
  assertEquals([...reused].filter(([, own]) => !own).map(([selector]) => selector), []);
});
