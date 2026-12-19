import { serverFor } from "../lsp/servers.ts";
import { languageFor } from "./language.ts";
import { languageOf, syntaxSpecs } from "./syntax.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
};

Deno.test("Lua files get a grammar, colors and a server", async () => {
  equal((await languageFor("init.lua"))?.language.name, "lua");
  equal(languageOf("a/b.lua"), "lua");
  equal(syntaxSpecs("b.lua").length > 0, true);
  equal(serverFor("x.lua")?.id, "lua");
});
