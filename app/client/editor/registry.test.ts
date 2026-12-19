import { ago, card } from "./registry.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

Deno.test("says how long ago in a few words", () => {
  const now = Date.parse("2026-12-19T00:00:00Z");
  equal(ago("2026-12-19T00:00:00Z", now), "today");
  equal(ago("2026-12-18T00:00:00Z", now), "1 day ago");
  equal(ago("2026-11-01T00:00:00Z", now), "1 month ago");
  equal(ago("2024-12-01T00:00:00Z", now), "2 years ago");
  equal(ago("", now), "");
});

Deno.test("the card names the change before it is made", () => {
  const nodes: { tag: string; text: string; className: string; children: unknown[] }[] = [];
  // A minimal document: only what `card` uses.
  const make = (tag: string) => {
    const node = { tag, textContent: "", className: "", children: [] as unknown[], dataset: {}, append(...c: unknown[]) { this.children.push(...c); } };
    nodes.push(node as never);
    return node;
  };
  (globalThis as { document?: unknown }).document = { createElement: make };
  const hit = {
    source: "std", scope: "std", package: "cli", id: "@std/cli", specifier: "@std/cli", name: "parseArgs", kind: "function",
    signature: "function parseArgs()", doc: "Parses.", version: "1.0.9", description: "CLI tools", score: 100,
    compat: { deno: true, node: true, bun: true, browser: false, workerd: false }, updated: "", repo: "denoland/std",
    value: "jsr:@std/cli@^1.0.9", link: "https://jsr.io/@std/cli",
  };
  card(hit as never);
  const texts = nodes.map((n) => n.textContent);
  equal(texts.includes('"@std/cli": "jsr:@std/cli@^1.0.9"'), true);
  equal(texts.includes('and inserts: import { parseArgs } from "@std/cli";'), true);
  equal(nodes.filter((n) => n.className === "chip off").length, 2);
});
