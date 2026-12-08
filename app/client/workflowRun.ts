/** A workflow run, read from the JSON lines of `act --json` in a terminal's output. */
import type { PlannedJob } from "./workflowPlan";

export type State = "queued" | "running" | "success" | "failure" | "skipped";
export type Step = { key: string; name: string; state: State; started?: number; ms?: number; lines: string[] };
export type Job = {
  /** What `act` calls this job, which tells matrix jobs apart. Empty until it starts. */
  key: string;
  id: string;
  name: string;
  state: State;
  started?: number;
  ms?: number;
  steps: Step[];
};
export type Run = {
  jobs: Job[];
  plan: PlannedJob[];
  state: "running" | "pass" | "fail" | "skipped";
  started: number;
  ms?: number;
  /** Some job needs a runner this computer cannot stand in for. */
  unsupported: boolean;
};

export type Event = {
  level: string;
  msg: string;
  job?: string;
  jobID?: string;
  stage?: string;
  stepID?: string[];
  /** `act` spells it this way for setting up and completing a job. */
  stepid?: string[];
  step?: string;
  raw_output?: boolean;
  stepResult?: string;
  jobResult?: string;
  /** Nanoseconds. */
  executionTime?: number;
};

const MAX_LINES = 2000;
const SETUP = "Main:--setup-job";
const COMPLETE = "Main:--complete-job";

const queued = (key: string, name: string): Step => ({ key, name, state: "queued", lines: [] });
const firstLine = (name: string) => name.trim().split("\n")[0];
const result = (word: string): State => (word === "success" || word === "skipped" ? word : "failure");

function newJob(id: string, name: string, plan?: PlannedJob): Job {
  const steps = plan && [
    queued(SETUP, "Set up job"),
    ...plan.steps.map((s) => queued(`Main:${s.id}`, firstLine(s.name))),
    queued(COMPLETE, "Complete job"),
  ];
  return { key: "", id, name, state: "queued", steps: steps ?? [] };
}

export function newRun(plan: PlannedJob[], now: number): Run {
  const jobs = plan.map((p) => newJob(p.id, p.name, p));
  return { jobs, plan, state: "running", started: now, unsupported: false };
}

function findJob(run: Run, key: string, id: string) {
  const found = run.jobs.find((j) => j.key === key) ?? run.jobs.find((j) => !j.key && j.id === id);
  // `act` puts the workflow's name before the job's.
  const name = key.slice(key.indexOf("/") + 1);
  if (found) return Object.assign(found, { key, name: found.key ? found.name : name });
  const job = Object.assign(newJob(id, name, run.plan.find((p) => p.id === id)), { key });
  const last = run.jobs.map((j) => j.id).lastIndexOf(id);
  run.jobs.splice(last < 0 ? run.jobs.length : last + 1, 0, job);
  return job;
}

function findStep(job: Job, key: string, name: string) {
  const found = job.steps.find((s) => s.key === key);
  if (found) return found;
  const [stage, id] = key.split(":");
  const step = queued(key, id === "--setup-job" || id === "--complete-job" || stage === "Main" ? name : `${stage} ${name}`);
  // Steps before the others go ahead of what has not started; the rest ahead of completing the job.
  const at = job.steps.findIndex((s) =>
    stage === "Pre" ? s.state === "queued" && s.key !== SETUP : s.key === COMPLETE && s.state === "queued"
  );
  job.steps.splice(at < 0 ? job.steps.length : at, 0, step);
  return step;
}

/** Nothing is left running or waiting once its job or run is over. */
function settle(item: Job | Step, now: number) {
  if (item.state === "queued") item.state = "skipped";
  if (item.state === "running") {
    item.state = "failure";
    item.ms = now - (item.started ?? now);
  }
}

/** Colors stay, as `[...m` sequences; whatever else could drive a terminal goes. */
const safe = (text: string) =>
  text.replace(/\n+$/, "").replace(/(\x1b\[[0-9;]*m)|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, (_, color) => color ?? "");
export const plain = (text: string) => safe(text).replace(/\x1b\[[0-9;]*m/g, "");

export function apply(run: Run, event: Event, now: number) {
  if (!event.job || !event.jobID) return;
  const job = findJob(run, event.job.trim(), event.jobID);
  if (event.msg.includes("Skipping unsupported platform")) {
    run.unsupported = true;
    job.state = "skipped";
    job.steps = [];
    return;
  }
  if (event.jobResult) {
    job.steps.forEach((step) => settle(step, now));
    job.state = result(event.jobResult);
    job.ms = now - (job.started ?? now);
    return;
  }
  if (job.state === "queued") Object.assign(job, { state: "running", started: now });

  const ids = event.stepID ?? event.stepid;
  if (!ids) {
    job.steps.filter((s) => s.state === "running").pop()?.lines.push(plain(event.msg));
    return;
  }
  const step = findStep(job, `${event.stage ?? "Main"}:${ids[0]}`, firstLine(event.step ?? ids[0]));
  // A composite action's own steps only add to the log of the step that uses it.
  const own = ids.length === 1 && !event.raw_output;
  if (own && event.stepResult) {
    step.state = result(event.stepResult);
    step.ms = event.executionTime !== undefined ? event.executionTime / 1e6 : now - (step.started ?? now);
    return;
  }
  if (step.state === "queued") Object.assign(step, { state: "running", started: now });
  if (own && event.msg.startsWith("⭐ Run ")) return;
  step.lines.push(...plain(event.msg).split("\n"));
  if (step.lines.length > MAX_LINES) step.lines.splice(0, step.lines.length - MAX_LINES);
}

export function finish(run: Run, mark: "pass" | "fail", now: number) {
  for (const job of run.jobs) {
    job.steps.forEach((step) => settle(step, now));
    settle(job, now);
  }
  run.state = mark === "fail" ? "fail" : run.unsupported ? "skipped" : "pass";
  run.ms = now - run.started;
}

const COLORS = [34, 33, 32, 35, 36, 31];

type Handlers = {
  start: () => void;
  event: (event: Event) => void;
  end: (mark: "pass" | "fail") => void;
};

const mark = (name: string) => `\x1b]7770;${name}\x07`;

/**
 * Follows a terminal's output for a run, between the marks `run_workflow.sh` prints. Takes each
 * chunk and returns what the terminal shows: `act`'s JSON lines as text, the rest untouched.
 */
export function runStream({ start, event, end }: Handlers) {
  const decoder = new TextDecoder();
  const jobs: string[] = [];
  let running = false;
  let lineStart = true;
  /** A JSON line that has not ended yet. */
  let held = "";
  /** The end of what was last shown, as a mark can be split between two chunks. */
  let tail = "";

  function readable(line: string) {
    let parsed: Event;
    try {
      parsed = JSON.parse(line);
    } catch {
      return line;
    }
    if (typeof parsed?.msg !== "string" || typeof parsed.level !== "string") return line;
    event(parsed);
    const text = safe(parsed.msg).replaceAll("\n", "\r\n");
    if (!parsed.job) return `${text}\r\n`;
    const job = safe(parsed.job.trim());
    if (!jobs.includes(job)) jobs.push(job);
    const color = COLORS[jobs.indexOf(job) % COLORS.length];
    return `\x1b[${color}m[${job}]\x1b[0m ${parsed.raw_output ? "  | " : ""}${text}\x1b[0m\r\n`;
  }

  return (data: Uint8Array) => {
    let rest = decoder.decode(data, { stream: true });
    let out = "";
    while (rest) {
      if (running && (held || (lineStart && rest[0] === "{"))) {
        const at = rest.indexOf("\n");
        if (at < 0) {
          held += rest;
          break;
        }
        out += readable(held + rest.slice(0, at + 1));
        held = tail = "";
        lineStart = true;
        rest = rest.slice(at + 1);
        continue;
      }
      // Up to the end of the line, or of the mark that starts a run.
      const seen = tail + rest;
      const began = seen.indexOf(mark("running"));
      const newline = rest.indexOf("\n");
      let length = newline < 0 ? rest.length : newline + 1;
      const markEnd = began + mark("running").length - tail.length;
      const begins = began >= 0 && markEnd <= length;
      if (begins) length = markEnd;
      const shown = rest.slice(0, length);
      const recent = tail + shown;
      out += shown;
      rest = rest.slice(length);
      lineStart = begins || shown.endsWith("\n");
      tail = recent.slice(-20);
      if (begins) {
        running = true;
        tail = "";
        jobs.length = 0;
        start();
      } else if (running) {
        const ended = (["pass", "fail"] as const).find((name) => recent.includes(mark(name)));
        if (ended) {
          running = false;
          tail = "";
          end(ended);
        }
      }
    }
    return out;
  };
}
