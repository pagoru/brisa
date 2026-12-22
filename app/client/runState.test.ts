import { endState, runId, runTitle } from "./runState.ts";

const same = (got: unknown, want: unknown) => {
  if (got !== want) throw new Error(`${got}, not ${want}`);
};
const task = { name: "dev", command: "deno task dev", cwd: "/p" };

Deno.test("a task that was stopped did not fail", () => {
  const long = 60_000;
  same(endState(0, false, long), "done");
  same(endState(2, false, long), "failed");
  same(endState(1, true, long), "stopped");
  same(endState(130, false, long), "stopped");
  same(endState(1, false, 500), "stopped");
});

Deno.test("each task of each project and folder has its own run", () => {
  const ids = [
    runId("/p", task), runId("/", task), runId("/p", { ...task, cwd: "/p/admin" }),
    runId("/p", { ...task, name: "test" }), runId("/p", { ...task, command: "npm run dev" }),
  ];
  same(new Set(ids).size, ids.length);
  same(runId("/p", { ...task }), ids[0]);
});

Deno.test("a tab names the folder of a task from a sub-project", () => {
  same(runTitle("/p", task), "dev");
  same(runTitle("/p", { ...task, cwd: "/p/apps/admin" }), "dev (apps/admin)");
  same(runTitle("/p", { ...task, cwd: "/p-two" }), "dev");
});
