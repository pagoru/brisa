import { ackDelay, atRest } from "./stream";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};

Deno.test("a page in use gets its pictures without a cap", () => {
  same(ackDelay(5000, 4995, 4900, 30), 0);
});

Deno.test("a page that moves by itself keeps to the frame rate", () => {
  same(ackDelay(5000, 4990, 1000, 50), 10);
  same(ackDelay(5000, 4000, 1000, 50), 0);
});

Deno.test("no screenshot between two keys", () => {
  same(atRest(5000, 4700), false);
  same(atRest(5000, 4300), true);
});
