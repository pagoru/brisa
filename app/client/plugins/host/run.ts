/** Runs a piece of code with the `brisa` of a plugin: the line of Plugin Tools and the API panel. */
import { bundle, link, type Linked } from "./compile";
import { serveCode } from "./core";
import { give, isGiven } from "./given";
import { api } from "./kit";
import type { Running } from "./registry";

const FILE = "code.tsx";
/** Everything of `@brisa/api` is there without an import. */
const wrap = (body: string) => `import { ${Object.keys(api).join(", ")} } from "@brisa/api";\nexport default async (brisa) => {\n${body}\n};\n`;

async function load(id: string, body: string) {
  const { code } = bundle({ [FILE]: wrap(body) }, FILE, isGiven);
  const module = await import(/* @vite-ignore */ await serveCode(id, code)) as { default: Linked };
  return link(module.default, give).exports.default as (brisa: unknown) => Promise<unknown>;
}

/** What an expression gives, or what statements return. */
export async function runCode(running: Running, text: string): Promise<unknown> {
  const code = text.trim().replace(/;$/, "");
  // Only code that is no expression fails to load as one: nothing runs before it is called.
  const run = await load(running.id, `return (${code}\n);`).catch(() => load(running.id, text));
  return run(running.brisa);
}
