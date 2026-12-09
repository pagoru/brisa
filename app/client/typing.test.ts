import { percentile, record, reset, stats } from "./latency.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

Deno.test("percentiles of the answer times", () => {
  const sorted = Array.from({ length: 100 }, (_, i) => i + 1);
  equal(percentile(sorted, 50), 50);
  equal(percentile(sorted, 95), 95);
  equal(percentile([], 95), 0);
});

Deno.test("keeps the editing requests only", () => {
  reset();
  record("complete", 10);
  record("complete", 30);
  record("sources", 999);
  equal(Object.keys(stats()), ["complete"]);
  equal(stats().complete, { count: 2, p50: 10, p95: 30, last: 30 });
});
