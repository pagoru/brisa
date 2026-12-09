import { byCommit, markOf, worstFirst, type Run } from "./runs.ts";

const assertEquals = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};

const run = (o: Partial<Run>): Run => ({ sha: "a", name: "CI", status: "completed", conclusion: "success", url: "u", at: "2026-01-01", ...o });

Deno.test("marks follow the workflow icons", () => {
  assertEquals(markOf(run({})), "green");
  assertEquals(markOf(run({ conclusion: "failure" })), "red");
  assertEquals(markOf(run({ status: "in_progress", conclusion: "" })), "yellow");
  assertEquals(markOf(run({ status: "queued", conclusion: "" })), "gray");
  assertEquals(markOf(run({ conclusion: "cancelled" })), "gray");
});

Deno.test("only the newest run of each workflow shows per commit", () => {
  const found = byCommit([run({ at: "2026-01-01", conclusion: "failure" }), run({ at: "2026-01-02" }), run({ name: "Lint" })]);
  assertEquals(found.get("a")?.map((r) => `${r.name}:${r.conclusion}`).sort(), ["CI:success", "Lint:success"]);
});

Deno.test("failures come first, then running, queued and passed", () => {
  const r = (status: string, conclusion: string) => ({ status, conclusion });
  const sorted = worstFirst([r("completed", "success"), r("queued", ""), r("in_progress", ""), r("completed", "failure")]);
  assertEquals(sorted.map(markOf), ["red", "yellow", "gray", "green"]);
});
