/**
 * Lets an editing request stop a long check that is running.
 * The service is one thread, so a check of a big file (a second or more) used to hold up the completion
 * that came with the next key. `stdin.ts` reads the requests in a worker and raises a flag in shared memory
 * as soon as an editing request arrives; the check looks at that flag often and gives up, and the queue
 * runs it again after the editing requests.
 */
const flag = new Int32Array(new SharedArrayBuffer(4));
/** Whether the running request may be stopped: only the long checks are. */
let stoppable = false;

/** The worker side. */
export const raise = (shared: SharedArrayBuffer) => Atomics.store(new Int32Array(shared), 0, 1);
export const memory = flag.buffer as SharedArrayBuffer;

/** Starts a request: the flag of a request that already finished must not stop this one. */
export function begin(canStop: boolean) {
  stoppable = canStop;
  Atomics.store(flag, 0, 0);
}

export const wanted = () => stoppable && Atomics.load(flag, 0) === 1;

export class Interrupted extends Error {
  constructor() {
    super("interrupted");
  }
}

/** Called inside loops that TypeScript does not watch itself. */
export function check() {
  if (wanted()) throw new Interrupted();
}

/** TypeScript throws its own error when its cancellation token says so. */
export const isInterrupted = (error: unknown) =>
  error instanceof Interrupted || (error as { constructor?: { name?: string } } | undefined)?.constructor?.name === "OperationCanceledException";
