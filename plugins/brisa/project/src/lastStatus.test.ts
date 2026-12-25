import { keepStatus, lastStatus } from "./lastStatus.ts";

function assertEquals(actual: unknown, expected: unknown) {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== b) throw new Error(`expected ${b}, got ${a}`);
}

function storage() {
  const all = new Map<string, string>();
  return {
    all,
    getItem: (key: string) => all.get(key) ?? null,
    setItem: (key: string, value: string) => void all.set(key, value),
    removeItem: (key: string) => void all.delete(key),
  };
}

Deno.test("keeps the status of each project", () => {
  const kept = storage();
  assertEquals(lastStatus("/a", kept), undefined);
  keepStatus("/a", { "/a/x": "ignored" }, kept);
  keepStatus("/b", {}, kept);
  assertEquals(lastStatus("/a", kept), { "/a/x": "ignored" });
  assertEquals(lastStatus("/b", kept), {});
});

Deno.test("a status that is too long, broken or does not fit is not used", () => {
  const kept = storage();
  keepStatus("/a", { "/a/x": "ignored" }, kept);
  keepStatus("/a", Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`/a/${i}`, "modified"])), kept);
  assertEquals(lastStatus("/a", kept), undefined);
  kept.all.set("brisa.status:/a", "{");
  assertEquals(lastStatus("/a", kept), undefined);
  keepStatus("/a", {}, { ...kept, setItem: () => { throw new Error("full"); } });
  assertEquals(kept.all.size, 0);
});
