// Writes the types of `@brisa/api` (app/client/plugins/api/brisa.d.ts) from the `ts api` blocks of
// docs/plugins, and what the API panel shows (reference.json), so that all of them say the same. Run it after
// changing the docs, or what the panels in plugins/brisa import from Brisa:
// node app/plugin-api.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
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

const root = fileURLToPath(new URL("..", import.meta.url));
const filesIn = (folder, ending) => readdirSync(folder, { recursive: true, encoding: "utf8" }).map((path) => path.replaceAll("\\", "/")).filter((path) => ending.test(path)).sort();

/** The modules of Brisa that its panels import, as `parts/git/popups` and `core/kv/value`. */
export function partsUsed() {
  const own = join(root, "plugins/brisa");
  const names = filesIn(own, /\.tsx?$/).filter((path) => !/\.test\.ts$/.test(path)).flatMap((path) =>
    [...readFileSync(join(own, path), "utf8").matchAll(/(?:from|import)\s*\(?"@brisa\/((?:parts|core)\/[^"?]+)"/g)].map(([, name]) => name)
  );
  return [...new Set(names)].filter((name) => !name.endsWith(".css")).sort();
}

/** `given.ts` has the packages; this has the modules, for a copy of a panel. */
function partsCode(used) {
  const path = (name) => (name.startsWith("parts/") ? `../../${name.slice(6)}` : `../../../${name}`);
  return `/** Made by app/plugin-api.mjs: the modules of Brisa that its panels import, for copies of them that somebody edits. */
${used.map((name, at) => `import * as m${at} from "${path(name)}";`).join("\n")}

export const parts: Record<string, unknown> = {
${used.map((name, at) => `  "@brisa/${name}": m${at},`).join("\n")}
};
`;
}

/** The types of those modules and of what they lead to, by the path that they get in `node_modules/@brisa`. */
function partsTypes(used) {
  const out = mkdtempSync(join(tmpdir(), "brisa-types-"));
  const config = join(root, "tsconfig.parts.json");
  try {
    writeFileSync(config, JSON.stringify({ extends: "./tsconfig.json", compilerOptions: { noEmit: false, declaration: true, emitDeclarationOnly: true, outDir: out, rootDir: "." } }));
    execFileSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "-p", config], { cwd: root, stdio: "inherit" });
    const at = (name) => name.replace(/^parts\//, "client/");
    const texts = Object.fromEntries(filesIn(join(out, "app"), /\.d\.ts$/).map((path) => [path.replace(/\.d\.ts$/, ""), readFileSync(join(out, "app", path), "utf8")]));
    const found = new Map();
    const add = (path) => {
      const name = [path, `${path}/index`].find((it) => texts[it] !== undefined);
      if (!name || found.has(name)) return;
      found.set(name, texts[name]);
      for (const [, to] of texts[name].matchAll(/(?:from |import\()"(\.[^"]+)"/g)) add(posix.join(posix.dirname(name), to.replace(/\.tsx?$/, "")));
    };
    used.forEach((name) => add(at(name)));
    return Object.fromEntries([...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, text]) => [`${name.replace(/^client\//, "parts/")}.d.ts`, text]));
  } finally {
    rmSync(out, { recursive: true });
    rmSync(config, { force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(target("brisa.d.ts"), types());
  writeFileSync(target("reference.json"), JSON.stringify(reference(pages)));
  const used = partsUsed();
  writeFileSync(target("../host/parts.ts"), partsCode(used));
  writeFileSync(target("parts.json"), `${JSON.stringify(partsTypes(used), null, 0)}\n`);
}
