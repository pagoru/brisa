import { plannedJobs } from "./workflowPlan.ts";
import { apply, type Event, finish, newRun, runStream } from "./workflowRun.ts";
import { clearRun, closeRun, isWorkflow, latestRuns, MAX_RUNS, projectRuns, setRunData, setWorkflowStatus } from "./workflows.ts";

const equal = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};

const WORKFLOW = `name: CI # comment
on: [push]
jobs:
  test:
    name: Tests
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      # a note
      - name: "Say hi"
        id: hi
        run: echo hi
      - run: |
          deno task build
          deno task test
  mac:
    runs-on: macos-latest
    steps:
      - run: "true"
  call:
    uses: ./.github/workflows/other.yml
`;

const event = (more: Partial<Event>): Event => ({ level: "info", msg: "", job: "CI/Tests", jobID: "test", ...more });
const step = (id: string, more: Partial<Event>) => event({ stage: "Main", stepID: [id], ...more });

Deno.test("only YAML files directly in .github/workflows are workflows", () => {
  const is = (path: string) => isWorkflow("/p", path);
  equal(is("/p/.github/workflows/ci.yml"), true);
  equal(is("/p/.github/workflows/release.YAML"), true);
  equal(is("/p/.github/workflows/notes.md"), false);
  equal(is("/p/.github/workflows/old/ci.yml"), false);
  equal(is("/p/sub/.github/workflows/ci.yml"), false);
  equal(is("/p/.github/dependabot.yml"), false);
});

Deno.test("a workflow's jobs and steps are named as act names them", () => {
  const [test, mac, ...rest] = plannedJobs(WORKFLOW);
  equal([test.name, mac.name, rest.length], ["Tests", "mac", 0]);
  equal(test.steps.map((s) => [s.id, s.name.split("\n")[0]]), [
    ["0", "actions/checkout@v4"],
    ["hi", "Say hi"],
    ["2", "deno task build"],
  ]);
});

Deno.test("events move steps from queued to how they ended", () => {
  const run = newRun(plannedJobs(WORKFLOW), 0);
  const states = () => run.jobs[0].steps.map((s) => s.state);
  apply(run, event({ stepid: ["--setup-job"], step: "Set up job", msg: "⭐ Run Set up job" }), 0);
  apply(run, event({ stepid: ["--setup-job"], step: "Set up job", stepResult: "success" }), 5);
  apply(run, step("0", { msg: "⭐ Run Main actions/checkout@v4" }), 5);
  equal(states(), ["success", "running", "queued", "queued", "queued"]);
  apply(run, step("0", { stepResult: "success", executionTime: 2_000_000_000 }), 9);
  apply(run, step("hi", { msg: "hi\n", raw_output: true }), 9);
  // A composite action's inner step does not end the step that uses it.
  apply(run, step("hi", { stepID: ["hi", "0"], stepResult: "success", msg: "inner done" }), 9);
  equal(states(), ["success", "success", "running", "queued", "queued"]);
  apply(run, step("hi", { stepResult: "failure" }), 10);
  apply(run, step("0", { stage: "Post", step: "actions/checkout@v4", msg: "⭐ Run Post" }), 11);
  apply(run, event({ jobResult: "failure" }), 12);
  apply(run, event({ job: "CI/mac", jobID: "mac", msg: "🚧  Skipping unsupported platform -- Try" }), 12);
  finish(run, "fail", 20);
  equal(states(), ["success", "success", "failure", "skipped", "failure", "skipped"]);
  equal(run.jobs[0].steps.map((s) => s.name).slice(3), ["deno task build", "Post actions/checkout@v4", "Complete job"]);
  equal([run.jobs[0].steps[1].ms, run.jobs[0].steps[2].lines], [2000, ["hi", "inner done"]]);
  equal(run.jobs.map((j) => j.state), ["failure", "skipped"]);
  equal(run.state, "fail");
});

Deno.test("each matrix job gets its own steps", () => {
  const run = newRun(plannedJobs(WORKFLOW), 0);
  apply(run, event({ job: "CI/Tests-1" }), 0);
  apply(run, event({ job: "CI/Tests-2" }), 0);
  equal(run.jobs.map((j) => [j.name, j.steps.length]), [["Tests-1", 5], ["Tests-2", 5], ["mac", 3]]);
});

Deno.test("JSON lines show as text during a run, even when split anywhere", () => {
  const line = JSON.stringify(event({ msg: "hi \x1b]7770;pass\x07", raw_output: true }));
  const output = `$ sh run\r\n{"msg":"mine","level":"info"}\r\n\x1b]7770;running\x07${line}\r\n? Pick an image ` +
    `\r\n\x1b]7770;pass\x07{"msg":"after","level":"info"}\r\n`;
  for (const size of [1, 7, output.length]) {
    const seen: string[] = [];
    const show = runStream({
      start: () => seen.push("start"),
      event: (e) => seen.push(e.msg),
      end: (mark) => seen.push(mark),
    });
    const bytes = new TextEncoder().encode(output);
    let shown = "";
    for (let i = 0; i < bytes.length; i += size) shown += show(bytes.slice(i, i + size));
    equal(seen, ["start", "hi \x1b]7770;pass\x07", "pass"]);
    // Outside a run nothing changes, and step output cannot send a mark of its own.
    equal(shown, output.replace(`${line}\r\n`, "\x1b[34m[CI/Tests]\x1b[0m   | hi ]7770;pass\x1b[0m\r\n"));
  }
});

Deno.test("a pass with a job that could not run is told apart", () => {
  const run = newRun([], 0);
  apply(run, event({ msg: "Skipping unsupported platform" }), 0);
  finish(run, "pass", 1);
  equal(run.state, "skipped");
});

Deno.test("closing a card keeps its run, and running again keeps the earlier one", () => {
  const root = "/history-test";
  // Each start is a moment later.
  let now = 1000;
  Date.now = () => ++now;
  const names = () => projectRuns(root).map((r) => [r.status, !!r.stopped]);
  // A run that is still going when its card closes ends as stopped, with its steps.
  const run = newRun(plannedJobs(WORKFLOW), 0);
  setWorkflowStatus(root, "a", "running");
  setRunData(root, "a", run);
  closeRun(root, "a", run);
  equal(names(), [["fail", true]]);
  equal(run.state, "fail");
  // Another run in the same card first moves the earlier result into the history.
  setWorkflowStatus(root, "b", "running");
  setWorkflowStatus(root, "b", "pass");
  setWorkflowStatus(root, "b", "running");
  equal(names(), [["fail", true], ["pass", false], ["running", false]]);
  // Clearing takes a run off the list.
  clearRun(root, projectRuns(root)[0].card);
  equal(projectRuns(root).length, 2);
  // Only the last runs of each workflow stay.
  for (let i = 0; i < MAX_RUNS + 5; i++) {
    setWorkflowStatus(root, "b", "pass");
    setWorkflowStatus(root, "b", "running");
  }
  equal(projectRuns(root).length <= MAX_RUNS + 1, true);
  equal(latestRuns(projectRuns(root)).length, 1);
});
