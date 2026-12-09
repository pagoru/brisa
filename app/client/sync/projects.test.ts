import type { Fetched } from "./merge";
import { mergeProjects, readList, repoKey } from "./projects";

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

const list = (...keys: string[]) =>
  JSON.stringify(Object.fromEntries(keys.map((k) => [k, { name: k.split("/").pop() }])));

function equal(actual: unknown, expected: unknown) {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== b) throw new Error(`${a} is not ${b}`);
}

function keysOf(over: Partial<Fetched>) {
  const result = mergeProjects(fetched(over));
  if (result.kind !== "merged") throw new Error(result.kind);
  return Object.keys(readList(result.text) ?? {});
}

Deno.test("one key for every address of a repository", () => {
  for (const address of [
    "https://github.com/pagoru/brisa.git",
    "https://github.com/pagoru/brisa",
    "git@github.com:pagoru/brisa.git",
    "ssh://git@github.com/pagoru/brisa.git",
    "https://user@GitHub.com/pagoru/brisa/",
  ]) equal(repoKey(address), "github.com/pagoru/brisa");
  equal(repoKey("/Users/me/brisa"), null);
  equal(repoKey("brisa"), null);
});

Deno.test("projects added on two computers are both kept", () => {
  const base = list("github.com/a/one");
  equal(
    keysOf({ base, local: list("github.com/a/one", "github.com/a/two"), theirs: list("github.com/a/one", "github.com/a/three") }),
    ["github.com/a/one", "github.com/a/three", "github.com/a/two"],
  );
});

Deno.test("a removal on one side is kept, unless the other side changed it", () => {
  const base = list("github.com/a/one", "github.com/a/two");
  equal(keysOf({ base, local: list("github.com/a/one"), theirs: base }), ["github.com/a/one"]);
  equal(keysOf({ base, local: base, theirs: list("github.com/a/two") }), ["github.com/a/two"]);
});

Deno.test("the first connection combines both lists", () => {
  equal(keysOf({ first: true, local: list("github.com/a/one"), theirs: list("github.com/a/two") }), [
    "github.com/a/one",
    "github.com/a/two",
  ]);
});

Deno.test("a list that is not an object waits", () => {
  equal(mergeProjects(fetched({ local: "[1]", theirs: "{}" })).kind, "broken");
});
