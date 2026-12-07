/** Which projects are running something in their terminals, shown or not. */
import { useSyncExternalStore } from "react";
import { ptyJobs } from "./backend";

/** Commands by project folder. A project with nothing running is left out. */
export type Jobs = ReadonlyMap<string, string[]>;

const EVERY = 1000;
/** Project folder by terminal id. */
const terminals = new Map<string, string>();
const listeners = new Set<() => void>();
let jobs: Jobs = new Map();
/** The last answer, by terminal id. */
let last: Record<string, string> = {};
let timer: ReturnType<typeof setTimeout> | undefined;
let asking = false;

export function byProject(owners: ReadonlyMap<string, string>, running: Record<string, string>): Jobs {
  const found = new Map<string, string[]>();
  for (const [id, root] of owners) {
    if (running[id]) found.set(root, [...(found.get(root) ?? []), running[id]]);
  }
  return found;
}

function publish(next: Jobs) {
  if (JSON.stringify([...next]) === JSON.stringify([...jobs])) return;
  jobs = next;
  listeners.forEach((listener) => listener());
}

async function poll() {
  timer = undefined;
  asking = true;
  last = await ptyJobs().catch(() => ({}));
  asking = false;
  publish(byProject(terminals, last));
  if (terminals.size) timer = setTimeout(poll, EVERY);
}

/** Follows a terminal of `root` until the returned function is called. */
export function watchJobs(id: string, root: string) {
  terminals.set(id, root);
  if (!timer && !asking) timer = setTimeout(poll, EVERY);
  return () => {
    terminals.delete(id);
    // Closing a terminal or a project clears its mark at once.
    publish(byProject(terminals, last));
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useJobs = () => useSyncExternalStore(subscribe, () => jobs);
