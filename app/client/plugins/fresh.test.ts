import { bundle } from "./host/compile.ts";
import { readManifest } from "./host/manifest.ts";
import { freshPlugin, idFor, LANGUAGES, STARTS, type Start, type Written } from "./fresh.ts";

Deno.test("what New Plugin writes can run", () => {
  for (const written of Object.keys(LANGUAGES) as Written[]) {
    for (const start of Object.keys(STARTS) as Start[]) {
      const { main, files } = freshPlugin("my-notes", 'My "Notes"', written, start);
      const { problems } = readManifest(files["plugin.json"], "my-notes");
      if (problems.length) throw new Error(problems.join("\n"));
      if (!(main in files)) throw new Error(`${main} is not there`);
      if (written !== "rust") bundle(files, main, (name) => name === "@brisa/api" || name.startsWith("react"));
    }
  }
});

Deno.test("the id of a new plugin is free", () => {
  const taken = ["notes", "notes-2"];
  const id = idFor(" Notes! ", (id) => taken.includes(id));
  if (id !== "notes-3") throw new Error(id);
  if (idFor("日本", () => false) !== "my-plugin") throw new Error("A name without letters has an id too");
});
