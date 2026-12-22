import { typed } from "../typing.ts";
import { handle, TYPING_GAP_MS } from "./terminalOutput.ts";

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const equal = (actual: unknown, expected: unknown) => {
  if (actual !== expected) throw new Error(`${actual} is not ${expected}`);
};

// Typing leaves timers behind, as it does in the app.
const test = (name: string, fn: () => Promise<void> | void) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

test("asks for the next piece once this one is drawn", () => {
  let asked = 0;
  let drawn = () => {};
  handle(() => asked++, (done) => (drawn = done), () => false);
  equal(asked, 0);
  drawn();
  equal(asked, 1);
});

test("a piece that cannot be drawn does not stop the terminal", () => {
  let asked = 0;
  const log = console.error;
  console.error = () => {};
  handle(() => asked++, () => {
    throw new Error("no");
  }, () => false);
  console.error = log;
  equal(asked, 1);
});

test("waits while someone types elsewhere, not for its own keys", async () => {
  let asked = 0;
  typed();
  handle(() => asked++, (done) => done(), () => true);
  equal(asked, 1);
  handle(() => asked++, (done) => done(), () => false);
  equal(asked, 1);
  await pause(TYPING_GAP_MS + 50);
  equal(asked, 2);
  await pause(700);
});
