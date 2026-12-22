import { IDLE_MS, typed, whenQuiet } from "./typing.ts";

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

Deno.test("held-back jobs run one by one, and a key press holds the rest again", async () => {
  const ran: string[] = [];
  typed();
  whenQuiet("a", () => ran.push("old a"));
  whenQuiet("a", () => {
    ran.push("a");
    typed();
  });
  whenQuiet("b", () => ran.push("b"));
  whenQuiet("c", () => ran.push("c"));
  await pause(IDLE_MS + 200);
  equal(ran, ["a"]);
  await pause(IDLE_MS);
  equal(ran, ["a", "b", "c"]);
});

Deno.test("a job asked for in a pause replaces the one still waiting its turn", async () => {
  const ran: string[] = [];
  typed();
  whenQuiet("a", () => {
    ran.push("a");
    whenQuiet("b", () => ran.push("new b"));
  });
  whenQuiet("b", () => ran.push("old b"));
  await pause(IDLE_MS + 200);
  equal(ran, ["a", "new b"]);
});
