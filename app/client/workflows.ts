/** Running GitHub workflows on this computer, and how each one went. */
import { isZip } from "./archive/zip";
import { message } from "./dialog";
import type { DockviewApi } from "dockview-react";
import { useSyncExternalStore } from "react";
import { loadCache, readFile, saveCache, workflowCommand } from "./backend";
import { type Handle, startTask } from "./background";
import { allowed, isOn } from "./plugins/store";
import { baseName, newTerminal } from "./project";
import { whenQuiet } from "./typing";
import { type PlannedJob, plannedJobs } from "./workflowPlan";
import { finish, type Run } from "./workflowRun";

/** `skipped`: it passed, but not every job could run here. */
export type Status = "running" | "pass" | "fail" | "skipped";

/** GitHub only reads the files directly in the project's `.github/workflows`. */
export function isWorkflow(root: string, path: string) {
  if (!isOn("workflows")) return false;
  // One in a zip has no repository to run in.
  if (isZip(root)) return false;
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

/** Presses Ctrl+C in a terminal card, which stops what it runs and keeps the shell. */
export const interruptCard = (root: string, card: string) => controls.get(key(root, card))?.interrupt();

/** The jobs a run was limited to, if it was. */
export const onlyJobs = (card: string) => sources.get(card)?.jobs;

/** Runs it in a new terminal card. */
export async function runWorkflow(api: DockviewApi, root: string, path: string) {
  if (!allowed("workflows", () => void runWorkflow(api, root, path))) return;
  try {
    const command = await workflowCommand(path.slice(root.length + 1));
    // Without a plan, steps just show up as they start.
    const plan = await readFile(path).then(plannedJobs).catch(() => []);
    const card = newTerminal(api, { name: baseName(path), command, cwd: root });
    plans.set(card, plan);
    sources.set(card, { path });
    names.set(key(root, card), baseName(path));
    paths.set(key(root, card), path.slice(root.length + 1));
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
/** The workflow file of each run, relative to the project. */
const paths = new Map<string, string>();
/** The jobs, steps and logs of each run, for showing it after its card is closed. */
const runData = new Map<string, Run>();
const dataVersion = new Map<string, number>();
const listeners = new Set<() => void>();
const dataListeners = new Set<() => void>();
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

function notify() {
  listeners.forEach((listener) => listener());
  loaded.forEach(scheduleSave);
}

export function setWorkflowStatus(root: string, card: string, status?: Status) {
  const k = key(root, card);
  report(root, card, k, status);
  if (status) {
    // Running again in the same card keeps the earlier run in the history.
    if (status === "running") archive(root, k);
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
    forget(k);
    controls.delete(k);
    sources.delete(card);
  }
  notify();
}

function forget(k: string) {
  for (const map of [statuses, names, times, paths, runData, dataVersion] as Map<string, unknown>[]) map.delete(k);
  stopping.delete(k);
  stopped.delete(k);
}

/** The latest run of a workflow in the history is kept under another id, with its result and logs. */
function archive(root: string, k: string) {
  const status = statuses.get(k);
  if (!status || status === "running") return;
  const copy = key(root, `h-${crypto.randomUUID()}`);
  statuses.set(copy, status);
  for (const map of [names, times, paths, runData] as Map<string, unknown>[]) {
    if (map.has(k)) map.set(copy, map.get(k));
  }
  if (stopped.has(k)) stopped.add(copy);
  stopped.delete(k);
  runData.delete(k);
  prune(root);
}

/** The most runs kept for each workflow file. */
export const MAX_RUNS = 20;

/** Drops the oldest finished runs of each workflow past the limit. Open cards and running runs stay. */
function prune(root: string) {
  const byName = new Map<string, WorkflowRun[]>();
  for (const run of projectRuns(root)) byName.set(run.name, [...(byName.get(run.name) ?? []), run]);
  for (const list of byName.values()) {
    for (const run of list.slice(0, Math.max(0, list.length - MAX_RUNS))) {
      const k = key(root, run.card);
      if (run.status !== "running" && !controls.has(k)) forget(k);
    }
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useWorkflowStatus = (root: string, card: string) =>
  useSyncExternalStore(subscribe, () => statuses.get(key(root, card)));

export type WorkflowRun = {
  /** The terminal card of a run, or its id in the history once the card is closed. */
  card: string;
  name: string;
  /** The workflow file, relative to the project. */
  path?: string;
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
      path: paths.get(k),
      status,
      at: times.get(k)?.at ?? 0,
      ended: times.get(k)?.ended,
      stopping: stopping.has(k),
      stopped: stopped.has(k),
    }))
    .sort((a, b) => a.at - b.at);
}

/** Each workflow's latest run: what the status marks follow. Older runs only show in the history. */
export function latestRuns(runs: WorkflowRun[]) {
  const latest = new Map<string, WorkflowRun>();
  for (const run of runs) latest.set(run.name, run);
  return [...latest.values()];
}

/** Whether the run's terminal card is open. */
export const hasCard = (root: string, run: WorkflowRun) => controls.has(key(root, run.card));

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
  const next = JSON.stringify([[...statuses], [...names], [...times], [...stopping], [...stopped], [...paths]]);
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
  // A run whose card is gone has nothing left to keep. An open card may run again under its name.
  if (controls.has(k)) {
    statuses.delete(k);
    times.delete(k);
    stopped.delete(k);
    runData.delete(k);
  } else forget(k);
  notify();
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
  notify();
  try {
    c.interrupt();
    if (await ended(k, 8000)) return;
    c.interrupt();
    if (await ended(k, 8000)) return;
    stopping.delete(k);
    notify();
    await message("It did not stop. Close its terminal card to end it, then check Docker for leftover containers.", {
      title: `Could not stop ${names.get(k) ?? "the workflow"}`,
      kind: "error",
    });
  } catch (e) {
    stopping.delete(k);
    notify();
    await message(String(e), { title: `Could not stop ${names.get(k) ?? "the workflow"}`, kind: "error" });
  }
}

/** Starts a new run, or runs the latest again in its card. */
export function runOrRerun(api: DockviewApi, root: string, path: string, latest?: WorkflowRun) {
  if (latest && canRerun(root, latest)) return rerunWorkflow(root, latest.card);
  return runWorkflow(api, root, path);
}

/** The steps and logs of a run, kept for the history. Called as output arrives. */
export function setRunData(root: string, card: string, run: Run) {
  const k = key(root, card);
  runData.set(k, run);
  dataVersion.set(k, (dataVersion.get(k) ?? 0) + 1);
  dataListeners.forEach((listener) => listener());
  scheduleSave(root);
}

/** Follows the steps and logs of one run while they change. */
export function useRunData(root: string, card: string) {
  const k = key(root, card);
  useSyncExternalStore(
    (listener) => (dataListeners.add(listener), () => void dataListeners.delete(listener)),
    () => dataVersion.get(k) ?? 0,
  );
  return runData.get(k);
}

/** The card was closed. Its run stays in the history; one still going ends there as stopped. */
export function closeRun(root: string, card: string, run?: Run) {
  const k = key(root, card);
  controls.delete(k);
  if (statuses.get(k) === "running") {
    if (run) finish(run, "fail", Date.now());
    stopping.delete(k);
    stopped.add(k);
    statuses.set(k, "fail");
    times.set(k, { at: times.get(k)?.at ?? Date.now(), ended: Date.now() });
  }
  if (run && statuses.has(k)) runData.set(k, run);
  if (!statuses.has(k)) forget(k);
  notify();
}

// Saved in `.brisa/workflow-runs.json`: not committed, the last MAX_RUNS of each workflow.
const CACHE = "workflow-runs";
const loaded = new Set<string>();
const written = new Map<string, string>();
const saving = new Map<string, number>();
const MAX_STEP_LINES = 200;
const MAX_LINE = 400;

type Saved = { id: string; name: string; path?: string; status: Status; at: number; ended?: number; stopped?: boolean; run?: Run };

/** Logs are cut to their last lines, so the file stays small. */
function slim(run: Run): Run {
  return {
    ...run,
    plan: [],
    jobs: run.jobs.map((job) => ({
      ...job,
      steps: job.steps.map((step) => ({ ...step, lines: step.lines.slice(-MAX_STEP_LINES).map((l) => l.slice(0, MAX_LINE)) })),
    })),
  };
}

function writeHistory(root: string) {
  if (!loaded.has(root)) return;
  const prefix = `${root}\n`;
  const runs: Saved[] = projectRuns(root).map((r) => ({
    id: r.card,
    name: r.name,
    path: r.path,
    status: r.status,
    at: r.at,
    ended: r.ended,
    stopped: r.stopped || undefined,
    run: runData.get(prefix + r.card) && slim(runData.get(prefix + r.card)!),
  }));
  const text = JSON.stringify({ runs });
  if (text === written.get(root)) return;
  written.set(root, text);
  saveCache(root, CACHE, text).catch(() => written.delete(root));
}

/** At most every few seconds, and not while someone types. */
function scheduleSave(root: string) {
  if (!loaded.has(root) || saving.has(root)) return;
  saving.set(root, window.setTimeout(() => {
    saving.delete(root);
    whenQuiet(`workflow-runs:${root}`, () => writeHistory(root));
  }, 3000));
}

/** Writes now, as the project closes. */
export function flushHistory(root: string) {
  clearTimeout(saving.get(root));
  saving.delete(root);
  writeHistory(root);
}

/** Forgets the finished runs, here and on disk. Open cards and running runs stay. */
export async function clearRuns(root: string) {
  for (const run of projectRuns(root)) {
    const k = key(root, run.card);
    if (run.status !== "running" && !controls.has(k)) forget(k);
  }
  notify();
  clearTimeout(saving.get(root));
  saving.delete(root);
  // With nothing left the file only says so.
  const text = JSON.stringify({ runs: [] });
  written.set(root, text);
  await saveCache(root, CACHE, text);
  if (projectRuns(root).length) scheduleSave(root);
}

/** Brings back the runs saved for the project. Anything that was still going when Brisa closed counts as stopped. */
export async function loadHistory(root: string) {
  try {
    const text = await loadCache(root, CACHE);
    if (text) written.set(root, text);
    const saved: Saved[] = text ? JSON.parse(text).runs ?? [] : [];
    for (const r of saved) {
      const id = r.id.startsWith("h-") ? r.id : `h-${r.id}`;
      const k = key(root, id);
      if (statuses.has(k)) continue;
      const running = r.status === "running";
      statuses.set(k, running ? "fail" : r.status);
      names.set(k, r.name);
      times.set(k, { at: r.at, ended: r.ended ?? (running ? r.at : undefined) });
      if (r.path) paths.set(k, r.path);
      if (r.stopped || running) stopped.add(k);
      if (r.run) runData.set(k, running ? (finish(r.run, "fail", r.at), r.run) : r.run);
    }
    prune(root);
  } catch {
    // A missing or broken copy means an empty history.
  }
  loaded.add(root);
  notify();
}
