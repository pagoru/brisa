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
    plans.set(newTerminal(api, { name: baseName(path), command, cwd: root }), plan);
  } catch (e) {
    await message(String(e), { title: `Could not run ${baseName(path)}`, kind: "error" });
  }
}

const statuses = new Map<string, Status>();
const listeners = new Set<() => void>();
const key = (root: string, card: string) => `${root}\n${card}`;

export function setWorkflowStatus(root: string, card: string, status?: Status) {
  if (status) statuses.set(key(root, card), status);
  else statuses.delete(key(root, card));
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useWorkflowStatus = (root: string, card: string) =>
  useSyncExternalStore(subscribe, () => statuses.get(key(root, card)));
