import type { Connection } from "./api.ts";
import { empty, everywhere, inEvery, names } from "./kinds.ts";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};
const env = (name: string, part: Partial<Connection> = {}): Connection => ({ ...empty(), id: name, name, kind: "other", endpoint: "https://s3.shop.example", signIn: "env", keep: "none", where: "project", ...part });

Deno.test("which connections every project has", () => {
  same((["here", "all", "project", "team"] as const).map((where) => inEvery(env("Backups", { where }))), [true, true, false, false]);
  same(everywhere(env("Backups", { where: "here" })).keep, "synced");
});

Deno.test("names as in a sentence", () => {
  same([1, 2, 3].map((n) => names(["Backups", "Releases", "Static"].slice(0, n).map((name) => env(name)))), ["Backups", "Backups and Releases", "Backups, Releases and Static"]);
});
