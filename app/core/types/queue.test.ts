import { priorityOf, RequestQueue } from "./queue.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};
const req = (id: number, method: string, path = "/a.ts") => ({ id, method, path });
const order = (queue: RequestQueue<ReturnType<typeof req>>, now = 0) => {
  const ids: number[] = [];
  for (let r; typeof (r = queue.next(now)) === "object";) ids.push(r.id);
  return ids;
};

Deno.test("editing requests run before a queued background scan", () => {
  const queue = new RequestQueue();
  queue.push(req(1, "problems", "/b.ts"), 0);
  queue.push(req(2, "problems", "/c.ts"), 0);
  queue.push(req(3, "complete"), 0);
  queue.push(req(4, "diagnostics"), 0);
  queue.push(req(5, "hover"), 0);
  equal(order(queue, 10_000), [3, 5, 4, 1, 2]);
});

Deno.test("a newer completion replaces the older one for the same file", () => {
  const queue = new RequestQueue();
  equal(queue.push(req(1, "complete"), 0), []);
  equal(queue.push(req(2, "complete", "/other.ts"), 0), []);
  equal(queue.push(req(3, "complete"), 0).map((r) => r.id), [1]);
  equal(order(queue), [2, 3]);
});

Deno.test("background work waits a moment after an editing request", () => {
  const queue = new RequestQueue();
  queue.push(req(1, "complete"), 1000);
  queue.push(req(2, "problems"), 1000);
  equal((queue.next(1000) as { id: number }).id, 1);
  equal(queue.next(1000), 800);
  equal(queue.next(1100), 700);
  equal((queue.next(1800) as { id: number }).id, 2);
});

Deno.test("a package that was just added is prepared before anything else", () => {
  if (priorityOf("prepare") !== 0) throw new Error("prepare must run with the editing requests");
});
