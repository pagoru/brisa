import { DELAY_MS, LINGER_MS, nextChange, railState, type Task, visible } from "./background.ts";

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

Deno.test("the rail button sweeps only once a running task would show", () => {
  equal(railState([task({})], new Set(), 1000 + DELAY_MS - 1), { running: false, failed: false });
  equal(railState([task({})], new Set(), 1000 + DELAY_MS), { running: true, failed: false });
});

Deno.test("the rail button stays red until the failure is seen or dismissed", () => {
  const failed = task({ status: "failed", ended: 2000 });
  equal(railState([failed], new Set(), 5000).failed, true);
  equal(railState([failed], new Set([1]), 5000).failed, false);
  equal(railState([{ ...failed, dismissed: true }], new Set(), 5000).failed, false);
});

Deno.test("a job that fails again and again is listed once", { sanitizeOps: false, sanitizeResources: false }, async () => {
  const { startTask, dismissFinished, currentTasks } = await import("./background.ts");
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  startTask("Fetching", { key: "fetch:a" }).fail("first");
  startTask("Fetching", { key: "fetch:b" }).fail("other project");
  startTask("Fetching", { key: "fetch:a" }).fail("second");
  await wait(300);
  equal(currentTasks().map((t) => t.error), ["other project", "second"]);
  dismissFinished();
  await wait(300);
});

Deno.test("clearing finished tasks redraws soon, not when the oldest one expires", { sanitizeOps: false, sanitizeResources: false }, async () => {
  const { startTask, dismissFinished, currentTasks } = await import("./background.ts");
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  startTask("Done job").done();
  startTask("Failed job").fail("boom");
  await wait(300);
  // The redraw after this leaves a far-off timer for the tasks' expiry.
  equal(currentTasks().length, 2);
  dismissFinished();
  await wait(300);
  equal(currentTasks().length, 0);
});
