/**
 * Everything Brisa does in the background, in one place: jobs report in, the rail's Background
 * Tasks button (and the toasts on the welcome screen) read out. See docs/background-tasks.md.
 */
import { useSyncExternalStore } from "react";
import { isTyping } from "./typing";

export type Status = "running" | "done" | "failed";

export type Task = {
  id: number;
  label: string;
  /** What it is doing now: a file name, a version, a step. */
  detail?: string;
  /** Known steps, so a bar can be drawn. Without it the task shows a spinner. */
  progress?: { done: number; total: number };
  status: Status;
  /** Why it failed. */
  error?: string;
  started: number;
  ended?: number;
  /** Failed and running tasks may offer these. */
  retry?: () => void;
  cancel?: () => void;
  /** Dismissed by the user, or aged out. */
  dismissed?: boolean;
};

/** A task shorter than this never shows up: most jobs are quick and would only flicker. */
export const DELAY_MS = 400;
/** How long a finished task stays. Failed tasks stay until dismissed. */
export const LINGER_MS = 1500;
/** Redraw gap while a key is pressed, and otherwise. */
const BUSY_GAP = 1000;
const GAP = 120;
const KEEP = 30;
/** Finished and failed tasks leave the list this long after they ended. */
export const EXPIRE_MS = 5 * 60_000;

let next = 1;
let tasks: Task[] = [];
let snapshot: readonly Task[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
/** When the pending redraw fires. */
let timerAt = 0;
let last = 0;
const listeners = new Set<() => void>();

/** Whether the toasts show this task at `now`. */
export function visible(task: Task, now: number) {
  if (task.dismissed) return false;
  if (task.status === "running") return now - task.started >= DELAY_MS;
  if (task.status === "failed") return true;
  // Done: only if it was long enough to have been seen, and only for a moment.
  const ended = task.ended ?? now;
  return ended - task.started >= DELAY_MS && now - ended < LINGER_MS;
}

/** When `visible` changes next for these tasks, for scheduling a redraw. */
export function nextChange(list: readonly Task[], now: number) {
  let soonest = Infinity;
  for (const t of list) {
    if (t.dismissed) continue;
    if (t.status === "running" && now - t.started < DELAY_MS) soonest = Math.min(soonest, t.started + DELAY_MS - now);
    if (t.status === "done" && t.ended !== undefined && now - t.ended < LINGER_MS) {
      soonest = Math.min(soonest, t.ended + LINGER_MS - now);
    }
  }
  return soonest;
}

function flush() {
  timer = undefined;
  timerAt = 0;
  last = Date.now();
  const now = last;
  tasks = tasks.filter((t) => !t.dismissed && !(t.status !== "running" && now - (t.ended ?? now) >= EXPIRE_MS));
  // Finished tasks are history for the list: the newest ones stay.
  const finished = tasks.filter((t) => t.status !== "running");
  if (finished.length > KEEP) {
    const drop = new Set(finished.slice(0, finished.length - KEEP));
    tasks = tasks.filter((t) => !drop.has(t));
  }
  snapshot = tasks.slice();
  listeners.forEach((l) => l());
  const ends = tasks.filter((t) => t.status !== "running").map((t) => (t.ended ?? now) + EXPIRE_MS - now);
  const wait = Math.min(nextChange(tasks, now), ...ends);
  if (wait !== Infinity) schedule(wait);
}

/** Redraws are gathered: at most one per gap, and a slower one while typing. */
function schedule(wait = 0) {
  const gap = isTyping() ? BUSY_GAP : GAP;
  const delay = Math.max(wait, last + gap - Date.now(), 0);
  const at = Date.now() + delay;
  // A pending redraw may be far off (a task about to expire): a change must not wait for it.
  if (timer !== undefined) {
    if (timerAt <= at) return;
    clearTimeout(timer);
  }
  timerAt = at;
  timer = setTimeout(flush, delay);
}

export type Handle = {
  readonly id: number;
  update(change: { detail?: string; done?: number; total?: number }): void;
  done(): void;
  fail(error: unknown): void;
};

type Options = {
  detail?: string;
  retry?: () => void;
  cancel?: () => void;
  /** Starting the same key again replaces the one that is running or failed. */
  key?: string;
  /** Automatic upkeep: shown while it runs and when it fails, but a success leaves nothing in the list. */
  quiet?: boolean;
};

const keyed = new Map<string, Task>();

/** Reports a job. Call `done` or `fail` when it ends. */
export function startTask(label: string, options: Options = {}): Handle {
  const existing = options.key ? keyed.get(options.key) : undefined;
  if (existing?.status === "running") {
    existing.status = "done";
    existing.ended = Date.now();
    existing.dismissed = true;
  } else if (existing?.status === "failed") existing.dismissed = true;
  const task: Task = { id: next++, label, detail: options.detail, status: "running", started: Date.now(), retry: options.retry, cancel: options.cancel };
  if (options.key) keyed.set(options.key, task);
  tasks = [...tasks, task];
  schedule();
  const change = (fn: () => void) => {
    if (task.status !== "running") return;
    fn();
    tasks = tasks.slice();
    schedule();
  };
  return {
    id: task.id,
    update: ({ detail, done, total }) =>
      change(() => {
        if (detail !== undefined) task.detail = detail;
        if (done !== undefined || total !== undefined) {
          task.progress = { done: done ?? task.progress?.done ?? 0, total: total ?? task.progress?.total ?? 0 };
        }
      }),
    done: () =>
      change(() => {
        task.status = "done";
        task.ended = Date.now();
        if (options.quiet) task.dismissed = true;
      }),
    fail: (error) =>
      change(() => {
        task.status = "failed";
        task.ended = Date.now();
        task.error = String(error);
      }),
  };
}

/** Runs `job` as a task. The result and errors pass through untouched. */
export async function track<T>(label: string, job: (task: Handle) => Promise<T>, options: Options = {}): Promise<T> {
  const task = startTask(label, options);
  try {
    const result = await job(task);
    task.done();
    return result;
  } catch (e) {
    task.fail(e);
    throw e;
  }
}

export function dismissTask(id: number) {
  const task = tasks.find((t) => t.id === id);
  if (!task || task.status === "running") return;
  task.dismissed = true;
  tasks = tasks.slice();
  schedule();
}

/** What the rail button shows: a sweep while something runs, a red ring for failures not yet seen in the list. */
export function railState(list: readonly Task[], seen: ReadonlySet<number>, now: number) {
  return {
    running: list.some((t) => t.status === "running" && !t.dismissed && now - t.started >= DELAY_MS),
    failed: list.some((t) => t.status === "failed" && !t.dismissed && !seen.has(t.id)),
  };
}

/** Clears the list's history: finished and failed tasks go, running ones stay. */
export function dismissFinished() {
  for (const t of tasks) if (t.status !== "running") t.dismissed = true;
  tasks = tasks.slice();
  schedule();
}

export function dismissFailed() {
  for (const t of tasks) if (t.status === "failed") t.dismissed = true;
  tasks = tasks.slice();
  schedule();
}

/** The tasks as of the last redraw. */
export const currentTasks = () => snapshot;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Every task, newest last, as of the last redraw. */
export const useTasks = () => useSyncExternalStore(subscribe, () => snapshot);
