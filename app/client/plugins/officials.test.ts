import { assertEquals } from "jsr:@std/assert";
import { partsUsed } from "../../plugin-api.mjs";
import types from "./api/parts.json" with { type: "json" };
import { bundle } from "./host/compile.ts";
import { readManifest } from "./host/manifest.ts";
import { plugins } from "./list.ts";

const own = new URL("../../../plugins/brisa/", import.meta.url);
const ids = [...Deno.readDirSync(own)].filter((it) => it.isDirectory).map((it) => it.name).sort();

Deno.test("each plugin of Brisa has the name of its row in Settings", () => {
  for (const id of ids) {
    const { manifest, problems } = readManifest(Deno.readTextFileSync(new URL(`${id}/plugin.json`, own)), id);
    assertEquals(problems, []);
    assertEquals([id, manifest?.name], [id, plugins.find((it) => it.id === id)?.name]);
  }
});

Deno.test("copies of the panels get all that they import (run `node app/plugin-api.mjs`)", () => {
  const given = [...Deno.readTextFileSync(new URL("host/parts.ts", import.meta.url)).matchAll(/^ {2}"@brisa\/([^"]+)"/gm)].map(([, name]) => name);
  assertEquals(given, partsUsed());
  const missing = partsUsed().filter((name) => ![`${name}.d.ts`, `${name}/index.d.ts`].some((path) => path in types));
  assertEquals(missing, []);
});

/** The files of a plugin, as `sourceOf` gives them. */
function filesOf(folder: URL, at = ""): Record<string, string> {
  return Object.assign({}, ...[...Deno.readDirSync(folder)].map((it) =>
    it.isDirectory ? filesOf(new URL(`${it.name}/`, folder), `${at}${it.name}/`) : { [at + it.name]: Deno.readTextFileSync(new URL(it.name, folder)) }
  ));
}

Deno.test("a copy of each plugin of Brisa can be built", () => {
  const packages = [...Deno.readTextFileSync(new URL("host/given.ts", import.meta.url)).matchAll(/["\s](react|codemirror|[@\w./-]+[/-][\w./-]+)"?[:,]/g)].map(([, name]) => name);
  for (const id of ids) bundle(filesOf(new URL(`${id}/`, own)), "src/main.tsx", (name) => name.startsWith("@brisa/") || packages.includes(name));
});
