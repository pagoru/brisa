// Writes the types of `@brisa/api` (app/client/plugins/api/brisa.d.ts) from the `ts api` blocks of
// docs/plugins, so that the docs, the types and the API panel say the same. Run it after changing the docs:
// node app/plugin-api.mjs
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const docs = fileURLToPath(new URL("../docs/plugins/", import.meta.url));
const target = fileURLToPath(new URL("client/plugins/api/brisa.d.ts", import.meta.url));

/** The types as one module. */
export function types() {
  const pages = readdirSync(docs, { recursive: true, encoding: "utf8" }).map((path) => path.replaceAll("\\", "/")).filter((path) => path.endsWith(".md")).sort();
  const blocks = pages.flatMap((page) =>
    [...readFileSync(docs + page, "utf8").matchAll(/^```ts api\n(.*?)^```/gms)].map(([, code]) => `// docs/plugins/${page}\n${code}`)
  );
  return `// Made by app/plugin-api.mjs from docs/plugins. Change it there.
import type { ComponentType, ReactNode } from "react";

${blocks.join("\n")}
export {};
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(target, types());
