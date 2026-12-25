/** When the page's pictures are asked for: soon while it is used, spared while it only moves by itself. */

/** How long after the mouse or a key the page counts as being used. */
const USED_MS = 1000;

/**
 * How long to wait before telling Chrome that a picture arrived. It sends nothing meanwhile, which caps the frame rate,
 * but it also drops what changes in that time, often the last picture of a change. So there is no cap while the page is used.
 */
export function ackDelay(now: number, lastFrame: number, lastInput: number, maxFps: number): number {
  if (now - lastInput < USED_MS) return 0;
  return Math.max(0, 1000 / Math.max(1, maxFps) - (now - lastFrame));
}

/** Whether the mouse and keys rest, so that exact pictures can take over. Chrome holds input back while it takes a screenshot. */
export const atRest = (now: number, lastInput: number) => now - lastInput >= 700;
