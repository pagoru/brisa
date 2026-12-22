import { assertEquals } from "jsr:@std/assert@1";
import { headText } from "./base";

function fake(changed: string[]) {
  const asked = { overview: 0, diff: 0 };
  // deno-lint-ignore no-explicit-any
  const ask: any = {
    overview: () => (asked.overview++, Promise.resolve({ top: "/p", changes: changed.map((path) => ({ path })) })),
    workingDiff: () => (asked.diff++, Promise.resolve({ binary: false, truncated: false, hunks: [{ key: "", old_start: 1, new_start: 1, lines: ["-old", "+new"] }] })),
    readFile: () => Promise.resolve("new\n"),
  };
  return { asked, ask };
}

Deno.test("one file change asks git once for all open editors", async () => {
  const { asked, ask } = fake(["a.ts"]);
  const event = new Event("brisa:fs");
  const texts = await Promise.all(["a", "b", "c"].map((name) => headText("/p", `/p/${name}.ts`, event, ask)));
  assertEquals(texts, ["old\n", "new\n", "new\n"]);
  assertEquals(asked, { overview: 1, diff: 1 });
});

Deno.test("the next change asks again", async () => {
  const { asked, ask } = fake([]);
  await headText("/p", "/p/a.ts", new Event("brisa:fs"), ask);
  await headText("/p", "/p/a.ts", new Event("brisa:fs"), ask);
  assertEquals(asked.overview, 2);
});

Deno.test("a file outside the repository has nothing to compare with", async () => {
  assertEquals(await headText("/p", "/other/a.ts", undefined, fake([]).ask), null);
});
