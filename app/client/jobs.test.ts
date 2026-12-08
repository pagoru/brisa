import { byProject } from "./jobs.ts";
import { runningTooltip } from "./runningTooltip.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

const owners = new Map([["1", "/code/a"], ["2", "/code/a"], ["3", "/code/b"]]);

Deno.test("groups busy terminals by project", () => {
  equal([...byProject(owners, { 1: "npm test", 3: "vite", 9: "closed" })], [
    ["/code/a", ["npm test"]],
    ["/code/b", ["vite"]],
  ]);
  equal(byProject(owners, {}).size, 0);
});

Deno.test("lists this project first, then the others", () => {
  const jobs = byProject(owners, { 1: "npm test", 3: "vite" });
  equal(
    runningTooltip("~/code/a", "/code/a", ["/code/a", "/code/b"], jobs),
    "~/code/a\n\nRunning:\nnpm test\n\nRunning in other projects:\nb: vite",
  );
  equal(runningTooltip("~/code/c", "/code/c", ["/code/c"], jobs), "~/code/c");
});
