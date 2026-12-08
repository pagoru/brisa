/** Running GitHub workflows on this computer, and how each one went. */
import { message } from "@tauri-apps/plugin-dialog";
import type { DockviewApi } from "dockview-react";
import { useSyncExternalStore } from "react";
import { workflowCommand } from "./backend.ts";
import { baseName, newTerminal } from "./project.ts";

/** `skipped`: it passed, but not every job could run here. */
export type Status = "running" | "pass" | "fail" | "skipped";

/** GitHub only reads the files directly in the project's `.github/workflows`. */
export function isWorkflow(root: string, path: string) {
  const folder = `${root}/.github/workflows/`;
  return path.startsWith(folder) && /^[^/]+\.ya?ml$/i.test(path.slice(folder.length));
}

/** Runs it in a new terminal card. */
export async function runWorkflow(api: DockviewApi, root: string, path: string) {
  try {
    const command = await workflowCommand(path.slice(root.length + 1));
    newTerminal(api, { name: baseName(path), command, cwd: root });
  } catch (e) {
    await message(String(e), { title: `Could not run ${baseName(path)}`, kind: "error" });
  }
}

/** Follows a terminal's output for the marks of a run. */
export function workflowWatcher(change: (status: Status) => void) {
  let skipped = false;
  let tail = "";
  const text = new TextDecoder();
  return {
    output(data: Uint8Array) {
      // The end of the last chunk, as the words can be split between two.
      const seen = tail + text.decode(data, { stream: true });
      skipped ||= seen.includes("Skipping unsupported platform");
      tail = seen.slice(-40);
    },
    mark(mark: string) {
      if (mark === "running") {
        skipped = false;
        tail = "";
      }
      if (mark === "running" || mark === "fail") change(mark);
      if (mark === "pass") change(skipped ? "skipped" : "pass");
    },
  };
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
