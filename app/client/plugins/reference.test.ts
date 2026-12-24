import made from "./api/reference.json" with { type: "json" };
import { bundle } from "./host/compile.ts";
import { fullName, rustExample, searchReference, type Reference } from "./reference.ts";

const { groups } = made as Reference;

Deno.test("the examples of the API can be read as code", () => {
  for (const { id, example } of groups.flatMap((it) => it.entries)) {
    const wrap = (body: string) => ({ "a.tsx": `export default async (brisa) => {\n${body}\n};` });
    const works = (body: string) => {
      try {
        return !!bundle(wrap(body), "a.tsx", () => true);
      } catch {
        return false;
      }
    };
    if (!works(`return (${example.replace(/;$/, "")}\n);`) && !works(example)) throw new Error(`${id}: ${example}`);
  }
});

Deno.test("searching the API", () => {
  const found = searchReference(groups, "read text").flatMap((group) => group.entries.map((it) => fullName(group, it)));
  if (found[0] !== "files.readText") throw new Error(found.join(", "));
  const files = groups.find((it) => it.id === "files")!;
  const rust = rustExample(files, files.entries.find((it) => it.name === "readText")!);
  if (rust !== "brisa.files().read_text(path)?") throw new Error(rust);
});
