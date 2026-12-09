import { DELAY_MS, LINGER_MS, nextChange, type Task, visible } from "./background.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

const task = (change: Partial<Task>): Task => ({ id: 1, label: "Job", status: "running", started: 1000, ...change });

Deno.test("a running task shows after the delay", () => {
  equal(visible(task({}), 1000 + DELAY_MS - 1), false);
  equal(visible(task({}), 1000 + DELAY_MS), true);
});

Deno.test("a quick task never shows", () => {
  equal(visible(task({ status: "done", ended: 1100 }), 1100), false);
});

Deno.test("a long task lingers, then goes", () => {
  const done = task({ status: "done", ended: 3000 });
  equal(visible(done, 3000 + LINGER_MS - 1), true);
  equal(visible(done, 3000 + LINGER_MS), false);
});

Deno.test("a failed task stays until dismissed", () => {
  const failed = task({ status: "failed", ended: 1100 });
  equal(visible(failed, 999_999), true);
  equal(visible({ ...failed, dismissed: true }, 1200), false);
});

Deno.test("the next redraw is when something changes", () => {
  equal(nextChange([task({})], 1100), 300);
  equal(nextChange([task({ status: "done", started: 0, ended: 3000 })], 3500), LINGER_MS - 500);
  equal(nextChange([task({ status: "failed", ended: 1100 })], 5000), Infinity);
});
