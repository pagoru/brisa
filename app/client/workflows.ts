/** Running GitHub workflows on this computer, and how each one went. */
import { message } from "@tauri-apps/plugin-dialog";
import type { DockviewApi } from "dockview-react";
import { useSyncExternalStore } from "react";
import { readFile, workflowCommand } from "./backend";
import { type Handle, startTask } from "./background";
import { baseName, newTerminal } from "./project";
import { type PlannedJob, plannedJobs } from "./workflowPlan";

/** `skipped`: it passed, but not every job could run here. */
export type Status = "running" | "pass" | "fail" | "skipped";

/** GitHub only reads the files directly in the project's `.github/workflows`. */
export function isWorkflow(root: string, path: string) {
  const folder = `${root}/.github/workflows/`;
  return path.startsWith(folder) && /^[^/]+\.ya?ml$/i.test(path.slice(folder.length));
}

/** The jobs and steps of each run's card. */
export const plans = new Map<string, PlannedJob[]>();

/** What a run's terminal card lets others do: type into its shell, press Ctrl+C, and name its failed jobs. */
export type Controls = { send: (text: string) => void; interrupt: () => void; failedJobs: () => string[] };
const controls = new Map<string, Controls>();
/** The workflow file of each run's card, and the jobs it was limited to. */
const sources = new Map<string, { path: string; jobs?: string[] }>();

export function registerControls(root: string, card: string, c: Controls) {
  controls.set(key(root, card), c);
  return () => void controls.delete(key(root, card));
}

/** The jobs a run was limited to, if it was. */
export const onlyJobs = (card: string) => sources.get(card)?.jobs;

/** Runs it in a new terminal card. */
export async function runWorkflow(api: DockviewApi, root: string, path: string) {
  try {
    const command = await workflowCommand(path.slice(root.length + 1));
    // Without a plan, steps just show up as they start.
    const plan = await readFile(path).then(plannedJobs).catch(() => []);
    const card = newTerminal(api, { name: baseName(path), command, cwd: root });
    plans.set(card, plan);
    sources.set(card, { path });
    names.set(key(root, card), baseName(path));
  } catch (e) {
    await message(String(e), { title: `Could not run ${baseName(path)}`, kind: "error" });
  }
}

export const LABEL: Record<Status, string> = {
  running: "Running",
  pass: "Passed",
  fail: "Failed",
  skipped: "Passed, jobs skipped",
};

/** The words for a run: it can also be stopping or have been stopped. */
export const labelOf = (run: WorkflowRun) => (run.stopping ? "Stopping…" : run.stopped ? "Stopped" : LABEL[run.status]);

const statuses = new Map<string, Status>();
/** When each run started, and when it ended. */
const times = new Map<string, { at: number; ended?: number }>();
/** The workflow file's name by card. */
const names = new Map<string, string>();
/** Runs that were asked to stop, and runs that ended after that. */
const stopping = new Set<string>();
const stopped = new Set<string>();
const listeners = new Set<() => void>();
const key = (root: string, card: string) => `${root}\n${card}`;

/** The background-task entry of each running run. */
const reports = new Map<string, Handle>();

function report(root: string, card: string, k: string, status?: Status) {
  if (status === "running") {
    reports.get(k)?.done();
    reports.set(k, startTask("Workflow running", {
      key: `workflow:${k}`,
      detail: names.get(k),
      cancel: () => void stopWorkflow(root, card),
    }));
    return;
  }
  const task = reports.get(k);
  reports.delete(k);
  if (status === "fail") task?.fail("The workflow failed. See its terminal.");
  else task?.done();
}

export function setWorkflowStatus(root: string, card: string, status?: Status) {
  const k = key(root, card);
  report(root, card, k, status);
  if (status) {
    statuses.set(k, status);
    if (status === "running") {
      times.set(k, { at: Date.now() });
      stopped.delete(k);
    } else {
      times.set(k, { at: times.get(k)?.at ?? Date.now(), ended: Date.now() });
      if (stopping.has(k)) stopped.add(k);
      stopping.delete(k);
    }
  } else {
    statuses.delete(k);
    names.delete(k);
    times.delete(k);
    stopping.delete(k);
    stopped.delete(k);
    controls.delete(k);
    sources.delete(card);
  }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useWorkflowStatus = (root: string, card: string) =>
  useSyncExternalStore(subscribe, () => statuses.get(key(root, card)));

export type WorkflowRun = {
  card: string;
  name: string;
  status: Status;
  at: number;
  ended?: number;
  stopping?: boolean;
  stopped?: boolean;
};

/** The runs of a project, in the order they started. */
export function projectRuns(root: string): WorkflowRun[] {
  const prefix = `${root}\n`;
  return [...statuses]
    .filter(([k]) => k.startsWith(prefix))
    .map(([k, status]) => ({
      card: k.slice(prefix.length),
      name: names.get(k) ?? "Workflow",
      status,
      at: times.get(k)?.at ?? 0,
      ended: times.get(k)?.ended,
      stopping: stopping.has(k),
      stopped: stopped.has(k),
    }));
}

/** The latest run of a workflow file, by its file name. */
export const latestRun = (runs: WorkflowRun[], name: string) => runs.filter((r) => r.name === name).pop();

/** All together: running wins, then a failure, then skipped jobs. No runs gives nothing. */
export function overall(runs: WorkflowRun[]): Status | undefined {
  for (const status of ["running", "fail", "skipped"] as const) if (runs.some((r) => r.status === status)) return status;
  return runs.length ? "pass" : undefined;
}

let snapshot = new Map<string, WorkflowRun[]>();
let version = "";
function runsOf(root: string) {
  const next = JSON.stringify([[...statuses], [...names], [...times], [...stopping], [...stopped]]);
  if (next !== version) {
    version = next;
    snapshot = new Map();
  }
  if (!snapshot.has(root)) snapshot.set(root, projectRuns(root));
  return snapshot.get(root)!;
}

export const useWorkflowRuns = (root: string) => useSyncExternalStore(subscribe, () => runsOf(root));

/** Takes the result off the list, and the file's mark in the tree. The card stays for another run. */
export function clearRun(root: string, card: string) {
  const k = key(root, card);
  if (statuses.get(k) === "running") return;
  statuses.delete(k);
  times.delete(k);
  stopped.delete(k);
  listeners.forEach((listener) => listener());
}

/** A finished run whose card is still open can run again in place. */
export const canRerun = (root: string, run: WorkflowRun) => run.status !== "running" && controls.has(key(root, run.card));
export const canStop = (run: WorkflowRun) => run.status === "running" && !run.stopping;

/** Runs again in the same card, so the run keeps its place. `jobs` limits it to those jobs. */
export async function rerunWorkflow(root: string, card: string, jobs?: string[]) {
  const k = key(root, card);
  const c = controls.get(k);
  const source = sources.get(card);
  if (!c || !source || statuses.get(k) === "running") return;
  try {
    const command = await workflowCommand(source.path.slice(root.length + 1), jobs);
    sources.set(card, { path: source.path, jobs });
    c.send(command);
  } catch (e) {
    await message(String(e), { title: `Could not run ${baseName(source.path)} again`, kind: "error" });
  }
}

/** The failed jobs of a run, by the ids the workflow file gives them. */
export const failedJobs = (root: string, card: string) => controls.get(key(root, card))?.failedJobs() ?? [];

/** The line that starts the run again, for copying. */
export async function copyCommand(root: string, card: string) {
  const source = sources.get(card);
  if (!source) return;
  const command = await workflowCommand(source.path.slice(root.length + 1), source.jobs);
  await navigator.clipboard.writeText(command);
}

/** Resolves true once the run is over, or false after `ms`. */
const ended = (k: string, ms: number) =>
  new Promise<boolean>((done) => {
    const check = () => {
      if (statuses.get(k) === "running") return;
      finish(true);
    };
    const timer = setTimeout(() => finish(false), ms);
    const finish = (over: boolean) => {
      clearTimeout(timer);
      listeners.delete(check);
      done(over);
    };
    listeners.add(check);
    check();
  });

/** Ctrl+C reaches `act`, which stops its containers. It is sent again once, then the person is told. */
export async function stopWorkflow(root: string, card: string) {
  const k = key(root, card);
  const c = controls.get(k);
  if (!c || statuses.get(k) !== "running" || stopping.has(k)) return;
  stopping.add(k);
  listeners.forEach((listener) => listener());
  try {
    c.interrupt();
    if (await ended(k, 8000)) return;
    c.interrupt();
    if (await ended(k, 8000)) return;
    stopping.delete(k);
    listeners.forEach((listener) => listener());
    await message("It did not stop. Close its terminal card to end it, then check Docker for leftover containers.", {
      title: `Could not stop ${names.get(k) ?? "the workflow"}`,
      kind: "error",
    });
  } catch (e) {
    stopping.delete(k);
    listeners.forEach((listener) => listener());
    await message(String(e), { title: `Could not stop ${names.get(k) ?? "the workflow"}`, kind: "error" });
  }
}

/** Starts a new run, or runs the latest again in its card. */
export function runOrRerun(api: DockviewApi, root: string, path: string, latest?: WorkflowRun) {
  if (latest && canRerun(root, latest)) return rerunWorkflow(root, latest.card);
  return runWorkflow(api, root, path);
}
