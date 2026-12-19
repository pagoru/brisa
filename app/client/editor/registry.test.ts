import { ago, card, isBareIdentifier, isKnown } from "./registry.ts";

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

Deno.test("names the project already has are not searched", () => {
  const doc = [
    'import { parseArgs } from "@std/cli";',
    'import express, { Router } from "express"',
    "import type {",
    "  Foo,",
    '} from "./foo"',
    "const { one, two } = obj;",
    "function local(arg: string) {}",
    "const run = (item) => item;",
  ].join("\n");
  for (const word of ["parseArgs", "express", "Router", "Foo", "one", "two", "local", "arg", "item", "run"]) equal([word, isKnown(doc, word)], [word, true]);
  for (const word of ["lodash", "cli", "foo", "Rout"]) equal([word, isKnown(doc, word)], [word, false]);
  // A package the config lists is installed, whatever its spelling.
  equal(isKnown("", "reactQuery", ["@tanstack/react-query"]), true);
  equal(isKnown("", "vueRouter", ["vue-router"]), true);
  equal(isKnown("", "zod", ["react"]), false);
  equal(isKnown("", ""), false);
});

Deno.test("the card for npm says where the package goes", () => {
  const nodes: { textContent: string; className: string }[] = [];
  (globalThis as { document?: unknown }).document = {
    createElement: () => {
      const node = { textContent: "", className: "", dataset: {}, append() {} };
      nodes.push(node);
      return node;
    },
  };
  const hit = {
    source: "npm", scope: "", package: "express", id: "express", specifier: "express", name: "express", kind: "package", signature: "", doc: "",
    version: "5.1.0", description: "Fast", score: 92, compat: { deno: false, node: false, bun: false, browser: false, workerd: false },
    updated: "", repo: "", value: "npm:express@^5.1.0", range: "^5.1.0", link: "https://www.npmjs.com/package/express",
  };
  card(hit as never, "package.json", "node");
  const texts = nodes.map((n) => n.textContent);
  equal(texts.includes('"express": "^5.1.0"'), true);
  equal(texts.includes("Adds to dependencies of package.json"), true);
  equal(texts.includes('and inserts: import express from "express";'), true);
  equal(nodes.some((n) => n.className === "chip off"), false);
  nodes.length = 0;
  card(hit as never, "deno.json", "deno");
  equal(nodes.map((n) => n.textContent).includes('"express": "npm:express@^5.1.0"'), true);
});

Deno.test("only a word that stands alone is looked up", () => {
  for (const yes of ["", "\n", "const d = ", "x = ", "foo(", "a, ", "something + 3 + ", "a +\n  ", "return ", "foo();\n", "if (x)\n  "]) {
    equal([yes, isBareIdentifier(yes)], [yes, true]);
  }
  for (const no of ["console.", "console?.", "const ", "let ", "var ", "function ", "class ", "export const ", "@", "x.y."]) {
    equal([no, isBareIdentifier(no)], [no, false]);
  }
});
