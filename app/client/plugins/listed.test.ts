import { askedBy, asksOf } from "./asks.ts";
import { isNewer, newIn, readIndex } from "./listed.ts";
import { readManifest } from "./host/manifest.ts";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};

const plugin = (id: string, more = {}) => ({ id, name: id, about: "It does", version: "1.0.0", brisa: "1", main: "main.ts", ...more });

Deno.test("the list leaves out what this Brisa cannot run", () => {
  const entry = (manifest: object) => ({ manifest, file: "a.zip", sha256: "", size: 1, by: "ada" });
  const { entries, harmful } = readIndex(JSON.stringify({ plugins: [entry(plugin("good")), entry(plugin("later", { brisa: "2" })), entry(plugin("git")), entry(plugin("bad"))], harmful: { bad: "why" } }));
  same(entries.map((it) => it.id), ["good"]);
  same(harmful, { bad: "why" });
  same(readIndex("{}").entries, []);
});

Deno.test("versions count by their numbers", () => {
  same(["1.10.0 1.9.9", "2.0.0 1.9.9", "1.0.0 1.0.0", "1.0.0 1.0.1"].map((it) => isNewer(...(it.split(" ") as [string, string]))), [true, true, false, false]);
});

Deno.test("a new version says what it asks for beyond the old one", () => {
  const of = (more: object) => readManifest(JSON.stringify(plugin("a", more)), "a").manifest!;
  same(newIn(of({ permissions: { files: "read" } }), of({ permissions: { files: "read" }, about: "Other" })), []);
  same(newIn(of({}), of({ permissions: { git: "read" }, changes: { log: "Colors" } })), ["See the Git repository", "log"]);
});

Deno.test("a project names plugins of Brisa and of others", () => {
  const source = `{ "plugins": { "http": "1", "tools": { "from": "https://example.com/tools", "version": "2" }, }, }`;
  same(askedBy(source), [{ id: "http", address: undefined }, { id: "tools", address: "https://example.com/tools" }]);
  same(asksOf(source), ["http"]);
});
