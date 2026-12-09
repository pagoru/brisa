import { restoreScript } from "./persist.ts";

const same = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
};

Deno.test("restore script fills an empty storage for the page's origin only", () => {
  const items: Record<string, string> = {};
  const storage = { get length() { return Object.keys(items).length; }, setItem: (k: string, v: string) => (items[k] = v) };
  const run = (origin: string) => new Function("location", "localStorage", restoreScript({ "http://a:1": '{"k":"v"}', cookies: "[]" }))({ origin }, storage);
  run("http://b:1");
  same(items, {});
  run("http://a:1");
  same(items, { k: "v" });
  run("http://a:1"); // not empty now: left alone
  same(Object.keys(items).length, 1);
});
