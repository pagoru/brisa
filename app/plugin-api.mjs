// Writes the types of `@brisa/api` (app/client/plugins/api/brisa.d.ts) from the `ts api` blocks of
// docs/plugins, and what the API panel shows (reference.json), so that all of them say the same. Run it after
// changing the docs:
// node app/plugin-api.mjs
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { reference } from "./plugin-reference.mjs";

const docs = fileURLToPath(new URL("../docs/plugins/", import.meta.url));
const target = (name) => fileURLToPath(new URL(`client/plugins/api/${name}`, import.meta.url));
const paths = readdirSync(docs, { recursive: true, encoding: "utf8" }).map((path) => path.replaceAll("\\", "/")).filter((path) => path.endsWith(".md")).sort();
const pages = Object.fromEntries(paths.map((path) => [path, readFileSync(docs + path, "utf8")]));

/** The types as one module. */
export function types() {
  const blocks = paths.flatMap((page) =>
    [...pages[page].matchAll(/^```ts api\n(.*?)^```/gms)].map(([, code]) => `// docs/plugins/${page}\n${code}`)
  );
  return `// Made by app/plugin-api.mjs from docs/plugins. Change it there.
import type { ComponentType, ReactNode } from "react";

${blocks.join("\n")}
export {};
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(target("brisa.d.ts"), types());
  writeFileSync(target("reference.json"), JSON.stringify(reference(pages)));
}
