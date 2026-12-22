/** Takes a terminal's output at a pace that leaves room for typing. Docs: docs/threads.md. */
import { isTyping } from "../typing";

/** Wait before the next piece while someone types outside this terminal. */
export const TYPING_GAP_MS = 150;

/**
 * Handles one piece of output with `draw`, then asks for the next one with `ready`: at once, or after a
 * while when someone types elsewhere. `own` says whether the last key went to this terminal, whose echo never waits.
 */
export function handle(ready: () => void, draw: (done: () => void) => void, own: () => boolean) {
  const next = () => {
    if (isTyping() && !own()) setTimeout(ready, TYPING_GAP_MS);
    else ready();
  };
  // A hidden window slows its timers, which drawing uses: the program must not wait for them.
  const hidden = globalThis.document?.hidden;
  try {
    draw(hidden ? () => {} : next);
  } catch (e) {
    console.error("terminal output", e);
    return next();
  }
  if (hidden) ready();
}
