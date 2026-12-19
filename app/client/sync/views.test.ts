import type { Fetched } from "./merge";
import { mergeViews, readViews, toMap, writeViews, type Map } from "./views";

const fetched = (over: Partial<Fetched>): Fetched => ({
  local: null,
  base: null,
  theirs: null,
  head: "abc",
  first: false,
  ourChanges: [],
  theirChanges: [],
  ...over,
});

const view = (name: string) => ({ name, icon: "layout", grid: { root: {}, width: 1, height: 1 } as never });
const file = (map: Record<string, string>) =>
  writeViews(Object.fromEntries(Object.entries(map).map(([id, name]) => [id, view(name)])));
const change = (time: number, before: string | null, after: string | null) => ({ time, before, after });

function equal(actual: unknown, expected: unknown) {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== b) throw new Error(`${a} is not ${b}`);
}

function names(over: Partial<Fetched>) {
  const result = mergeViews(fetched(over));
  if (result.kind !== "merged") throw new Error(result.kind);
  const map: Map = readViews(result.text) ?? {};
  return { names: Object.fromEntries(Object.entries(map).map(([id, v]) => [id, v.name])), conflicts: result.conflicts };
}

Deno.test("views of both computers are kept the first time", () => {
  const out = names({ first: true, local: file({ a: "Code" }), theirs: file({ b: "Git" }) });
  equal(out.names, { a: "Code", b: "Git" });
  equal(out.conflicts.length, 0);
});

Deno.test("a view changed on one side only takes that change", () => {
  const base = file({ a: "Code" });
  equal(names({ base, local: base, theirs: file({ a: "Code 2" }) }).names, { a: "Code 2" });
  equal(names({ base, local: file({ a: "Code 3" }), theirs: base }).names, { a: "Code 3" });
});

Deno.test("a view deleted on one side is deleted", () => {
  const base = file({ a: "Code", b: "Git" });
  equal(names({ base, local: file({ a: "Code" }), theirs: base }).names, { a: "Code" });
  equal(names({ base, local: base, theirs: file({ b: "Git" }) }).names, { b: "Git" });
});

Deno.test("the newer change wins and the other is noted", () => {
  const base = file({ a: "Code" });
  const out = names({
    base,
    local: file({ a: "Mine" }),
    theirs: file({ a: "Theirs" }),
    ourChanges: [change(10, base, file({ a: "Mine" }))],
    theirChanges: [change(20, base, file({ a: "Theirs" }))],
  });
  equal(out.names, { a: "Theirs" });
  equal(out.conflicts.map((c) => [c.winner, c.kept.name, c.other.name]), [["repository", "Theirs", "Mine"]]);
});

Deno.test("an invalid file waits", () => {
  equal(mergeViews(fetched({ local: "[]" })).kind, "broken");
  equal(mergeViews(fetched({ theirs: "nope" })).kind, "broken");
});

Deno.test("toMap leaves the id and the synced marker out of the file", () => {
  const map = toMap([{ ...view("Code"), id: "a", synced: true }]);
  equal(Object.keys(map.a).sort(), ["grid", "icon", "name"]);
});
