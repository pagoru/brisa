/**
 * One signal for "the mouse or the keyboard is in use". What moves on its own gives way meanwhile (pace.ts, glow.tsx):
 * each of its changes makes the web view put the whole window together again, and a move or a key waits for that.
 */

/** Quiet time after the last move or key before everything moves as it did. */
export const REST_MS = 3000;

let used = false;
let last = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<(used: boolean) => void>();

function set(next: boolean) {
  used = next;
  listeners.forEach((listener) => listener(next));
}

/** One timer for a whole burst: moves come by the hundred, so none of them starts its own. */
function rest() {
  const left = last + REST_MS - Date.now();
  timer = left > 0 ? setTimeout(rest, left) : undefined;
  if (!timer) set(false);
}

/** Called for each move, press, scroll and key. */
export function touched() {
  last = Date.now();
  if (timer) return;
  timer = setTimeout(rest, REST_MS);
  set(true);
}

export const inUse = () => used;

/** Calls `listener` when the use starts or stops. Returns the function that stops listening. */
export function onUse(listener: (used: boolean) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Starts listening to the mouse and the keyboard of the window. */
export function watchUse() {
  let x = -1;
  let y = -1;
  window.addEventListener("pointermove", (e) => {
    // The web view also reports a pointer that holds still, when something moves under it.
    if (e.screenX === x && e.screenY === y) return;
    x = e.screenX;
    y = e.screenY;
    touched();
  }, { capture: true, passive: true });
  for (const type of ["pointerdown", "wheel", "keydown"]) window.addEventListener(type, touched, { capture: true, passive: true });
}
