import { keeper, type Kept } from "./keep.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const at = (model: string): Kept => ({ endpoint: "http://localhost:11434", model });

Deno.test("renews the model until it is told to stop, also after a failure", async () => {
  let asked = 0;
  const keep = keeper(() => (asked++, Promise.reject(new Error("not running"))), 10, 0);
  keep(at("a"));
  while (asked < 3) await wait(5);
  keep(undefined);
  const then = asked;
  await wait(50);
  equal(asked, then);
});

Deno.test("loads only the model that was left in the settings", async () => {
  const asked: string[] = [];
  const keep = keeper(({ model }) => (asked.push(model), Promise.resolve()), 60_000, 30);
  for (const model of ["q", "qw", "qwen", "qwen"]) keep(at(model));
  await wait(80);
  equal(asked, ["qwen"]);
  keep(at("other"));
  await wait(80);
  equal(asked, ["qwen", "other"]);
  keep(undefined);
});

Deno.test("a slow load of the last model does not go on renewing it", async () => {
  const asked: string[] = [];
  let loaded = () => {};
  const keep = keeper(({ model }) => (asked.push(model), new Promise<void>((done) => (loaded = done))), 5, 0);
  keep(at("slow"));
  while (!asked.length) await wait(2);
  keep(undefined);
  loaded();
  await wait(40);
  equal(asked, ["slow"]);
});
