import { checkOrder, emptyCache, parse, staleFiles, trim, VERSION, type Cache } from "./cache.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

const problem = { from: 0, to: 1, line: 1, column: 0, error: true, message: "x" };
/** a imports b, b imports c. */
const cache = (): Cache => ({
  version: VERSION,
  fingerprint: "f",
  files: {
    "/a": { stamp: "1", deps: { "/b": "2" }, problems: [problem] },
    "/b": { stamp: "2", deps: { "/c": "3" }, problems: [] },
    "/c": { stamp: "3", deps: {}, problems: [] },
  },
});
const now = { "/a": "1", "/b": "2", "/c": "3" };

Deno.test("nothing is stale when nothing changed", () => {
  equal([...staleFiles(cache(), "f", now)], []);
});

Deno.test("a changed file and everything that imports it, even through others, is stale", () => {
  equal([...staleFiles(cache(), "f", { ...now, "/c": "9" })].sort(), ["/a", "/b", "/c"]);
  equal([...staleFiles(cache(), "f", { ...now, "/b": "9" })].sort(), ["/a", "/b"]);
  equal([...staleFiles(cache(), "f", { ...now, "/a": "9" })], ["/a"]);
});

Deno.test("a deleted file is stale, and so are its importers", () => {
  const { "/c": _, ...rest } = now;
  equal([...staleFiles(cache(), "f", rest)].sort(), ["/a", "/b", "/c"]);
});

Deno.test("another fingerprint (tsconfig, TypeScript or lock file changed) makes everything stale", () => {
  equal([...staleFiles(cache(), "g", now)].sort(), ["/a", "/b", "/c"]);
});

Deno.test("the scan checks new and stale files, open ones first, and skips the rest", () => {
  const stale = staleFiles(cache(), "f", { ...now, "/c": "9", "/d": "1" });
  equal(checkOrder(["/a", "/b", "/c", "/d"], cache(), stale, new Set(["/c"])), ["/c", "/a", "/b", "/d"]);
  equal(checkOrder(["/a", "/b", "/c"], cache(), new Set(), new Set()), []);
});

Deno.test("a file from another version or a broken one is dropped", () => {
  equal(parse(JSON.stringify({ ...cache(), version: VERSION + 1 })), undefined);
  equal(parse("{not json"), undefined);
  equal(parse(null), undefined);
  equal(parse(JSON.stringify(cache()))?.fingerprint, "f");
  equal(emptyCache("x").files, {});
});

Deno.test("trimming drops files without problems first", () => {
  const big = cache();
  const limit = JSON.stringify(big).length - 10;
  const trimmed = trim(big, limit);
  equal(Object.keys(trimmed.files).includes("/a"), true);
  equal(Object.keys(trimmed.files).length < 3, true);
  equal(trim(big, 1e9), big);
});
