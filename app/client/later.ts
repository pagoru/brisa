/** Work for the first moments of a project that nobody is waiting for: one job at a time, after what is on screen. */
import { isTyping } from "./typing";

/** Until the project on screen is ready. */
const FIRST_MS = 2500;
/** Between two jobs, so clicks and keys get their turn. */
const BETWEEN_MS = 200;

const waiting = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function next() {
  timer = undefined;
  const [job] = waiting;
  if (!job) return;
  if (!isTyping()) {
    waiting.delete(job);
    job();
  }
  timer = setTimeout(next, BETWEEN_MS);
}

/** Runs `job` in its turn. Returns the function that takes it out of the line. */
export function later(job: () => void) {
  waiting.add(job);
  timer ??= setTimeout(next, FIRST_MS);
  return () => void waiting.delete(job);
}
