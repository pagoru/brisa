import { isWorkflow, type Status, workflowWatcher } from "./workflows.ts";

const equal = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};

Deno.test("only YAML files directly in .github/workflows are workflows", () => {
  const is = (path: string) => isWorkflow("/p", path);
  equal(is("/p/.github/workflows/ci.yml"), true);
  equal(is("/p/.github/workflows/release.YAML"), true);
  equal(is("/p/.github/workflows/notes.md"), false);
  equal(is("/p/.github/workflows/old/ci.yml"), false);
  equal(is("/p/sub/.github/workflows/ci.yml"), false);
  equal(is("/p/.github/dependabot.yml"), false);
});

Deno.test("a pass with a skipped job is told apart, even across two chunks", () => {
  const seen: Status[] = [];
  const watcher = workflowWatcher((status) => seen.push(status));
  const output = (text: string) => watcher.output(new TextEncoder().encode(text));
  watcher.mark("running");
  output("Skipping unsupp");
  output("orted platform");
  watcher.mark("pass");
  watcher.mark("running");
  output("done");
  watcher.mark("pass");
  watcher.mark("nonsense");
  equal(seen, ["running", "skipped", "running", "pass"]);
});
