import { losses } from "./restart";

Deno.test("a restart only asks when it would end something", () => {
  const cases: [string, string][] = [
    [losses([], false), ""],
    [losses(["deno task dev", "top"], false), "These stop: deno task dev, top."],
    [losses([], true), "Temporary projects are discarded."],
  ];
  for (const [found, expected] of cases) {
    if (found !== expected) throw new Error(`${found} !== ${expected}`);
  }
});
