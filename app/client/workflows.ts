/** Running GitHub workflows on this computer, and how each one went. */
import { message } from "@tauri-apps/plugin-dialog";
import type { DockviewApi } from "dockview-react";
import { useSyncExternalStore } from "react";
import { readFile, workflowCommand } from "./backend";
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

/** Runs it in a new terminal card. */
export async function runWorkflow(api: DockviewApi, root: string, path: string) {
  try {
    const command = await workflowCommand(path.slice(root.length + 1));
    // Without a plan, steps just show up as they start.
    const plan = await readFile(path).then(plannedJobs).catch(() => []);
    const card = newTerminal(api, { name: baseName(path), command, cwd: root });
    plans.set(card, plan);
    names.set(key(root, card), baseName(path));
  } catch (e) {
    await message(String(e), { title: `Could not run ${baseName(path)}`, kind: "error" });
  }
}

const statuses = new Map<string, Status>();
/** The workflow file's name by card. */
const names = new Map<string, string>();
const listeners = new Set<() => void>();
const key = (root: string, card: string) => `${root}\n${card}`;

export function setWorkflowStatus(root: string, card: string, status?: Status) {
  if (status) statuses.set(key(root, card), status);
  else {
    statuses.delete(key(root, card));
    names.delete(key(root, card));
  }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useWorkflowStatus = (root: string, card: string) =>
  useSyncExternalStore(subscribe, () => statuses.get(key(root, card)));

export type WorkflowRun = { card: string; name: string; status: Status };

/** The runs of a project, in the order they started. */
export function projectRuns(root: string): WorkflowRun[] {
  const prefix = `${root}\n`;
  return [...statuses]
    .filter(([k]) => k.startsWith(prefix))
    .map(([k, status]) => ({ card: k.slice(prefix.length), name: names.get(k) ?? "Workflow", status }));
}

/** All together: running wins, then a failure, then skipped jobs. No runs gives nothing. */
export function overall(runs: WorkflowRun[]): Status | undefined {
  for (const status of ["running", "fail", "skipped"] as const) if (runs.some((r) => r.status === status)) return status;
  return runs.length ? "pass" : undefined;
}

let snapshot = new Map<string, WorkflowRun[]>();
let version = "";
function runsOf(root: string) {
  const next = JSON.stringify([[...statuses], [...names]]);
  if (next !== version) {
    version = next;
    snapshot = new Map();
  }
  if (!snapshot.has(root)) snapshot.set(root, projectRuns(root));
  return snapshot.get(root)!;
}

export const useWorkflowRuns = (root: string) => useSyncExternalStore(subscribe, () => runsOf(root));
