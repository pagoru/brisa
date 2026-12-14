import { restoreScript } from "./persist.ts";

const same = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
};

function run(snapshots: Record<string, string>, location: object, items: Record<string, string>, scope = "", seen: string[] = []) {
  const storage = { getItem: (k: string) => items[k] ?? null, setItem: (k: string, v: string) => (items[k] = v) };
  new Function("location", "localStorage", restoreScript(snapshots, scope, seen))(location, storage);
  return items;
}

Deno.test("restore script fills the page's origin only", () => {
  const snaps = { "http://a:1": '{"k":"v"}', cookies: "[]" };
  same(run(snaps, { origin: "http://b:1", hostname: "b" }, {}), {});
  same(run(snaps, { origin: "http://a:1", hostname: "a" }, {}), { k: "v" });
});

Deno.test("restore script makes a stale profile match the copy: new values, no deleted keys", () => {
  const snaps = { "http://a:1": '{"k":"v","theme":"light"}' };
  same(run(snaps, { origin: "http://a:1", hostname: "a" }, { theme: "dark", lang: "es" }), { theme: "light", k: "v" });
});

Deno.test("a new port gets the project's last copy for that host", () => {
  const snaps = { "site:/p|localhost": '{"k":"v"}', "site:/q|localhost": '{"other":"1"}' };
  same(run(snaps, { origin: "http://localhost:9", hostname: "localhost" }, {}, "/p"), { k: "v" });
  same(run(snaps, { origin: "http://127.0.0.1:9", hostname: "127.0.0.1" }, {}, "/p"), { k: "v" });
  same(run(snaps, { origin: "http://localhost:9", hostname: "localhost" }, {}, ""), {});
});

Deno.test("an origin restored once in this run is left alone, so a deleted key stays deleted", () => {
  const snaps = { "http://a:1": '{"lang":"es","k":"v"}' };
  same(run(snaps, { origin: "http://a:1", hostname: "a" }, { k: "v" }, "", ["http://a:1"]), { k: "v" });
  same(run(snaps, { origin: "http://a:1", hostname: "a" }, {}, "", ["http://other:1"]), { lang: "es", k: "v" });
});
