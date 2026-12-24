import { mergeS3 } from "./s3.ts";

const equal = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};
const text = (value: object) => JSON.stringify(value);
const merge = (local: object | null, base: object | null, theirs: object | null, times: [number, number] = [1, 2], first = false) => {
  const change = (time: number, after: object | null) => [{ time, before: base && text(base), after: after && text(after) }];
  const done = mergeS3({ local: local && text(local), base: base && text(base), theirs: theirs && text(theirs), head: "x", first, ourChanges: change(times[0], local), theirChanges: change(times[1], theirs) });
  return done.kind === "merged" ? done.text && JSON.parse(done.text) : done.kind;
};
const one = { name: "One" }, two = { name: "Two", keys: { data: "x" } };

Deno.test("connections of both computers come together", () => {
  equal(merge({ a: one }, {}, { b: two }), { a: one, b: two });
  equal(merge({ a: one }, null, { b: two }), { a: one, b: two });
  equal(merge(null, null, { b: two }, [1, 2], true), { b: two });
  equal([merge({ a: one }, null, null), merge(null, null, {})], [{ a: one }, null]);
});

Deno.test("a removed connection stays removed, and the newer change wins whole", () => {
  equal(merge({}, { a: one }, { a: one }), {});
  equal(merge({ a: one }, { a: one }, {}), {});
  const [ours, theirs] = [{ a: { name: "Ours" } }, { a: { ...two, name: "Theirs" } }];
  equal([merge(ours, { a: one }, theirs, [1, 2]), merge(ours, { a: one }, theirs, [3, 2])], [theirs, ours]);
});

Deno.test("a file that cannot be read stops the sync", () => {
  equal(mergeS3({ local: "{", base: null, theirs: "{}", head: "x", first: false, ourChanges: [], theirChanges: [] }), { kind: "broken" });
});
