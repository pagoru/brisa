import type { Connection } from "./api.ts";
import { empty, everywhere, hereOnly, names } from "./kinds.ts";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};
const env = (name: string, part: Partial<Connection> = {}): Connection => ({ ...empty(), id: name, name, kind: "other", endpoint: "https://s3.shop.example", signIn: "env", keep: "none", where: "project", ...part });

Deno.test("connections of a project's .env can go everywhere, but not storage on this computer", () => {
  const all = [env("Backups"), env("Static"), env("Local", { endpoint: "http://localhost:9000" }), env("Typed", { signIn: "typed" }), env("Team", { where: "team" }), everywhere(env("Releases"))];
  same(hereOnly(all).map((c) => c.id), ["Backups", "Static"]);
  same(hereOnly(all.map(everywhere)), []);
});

Deno.test("names as in a sentence", () => {
  same([1, 2, 3].map((n) => names(["Backups", "Releases", "Static"].slice(0, n).map((name) => env(name)))), ["Backups", "Backups and Releases", "Backups, Releases and Static"]);
});
