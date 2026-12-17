/**
 * Setting `debug.stallLog`: finds what froze the window. A frame that takes over 200 ms is written, with the
 * commands and `brisa:` events of the second before it, to `.brisa/stalls.txt` in the project.
 * Docs: docs/threads.md.
 */
import { createPath, writeFile } from "./backend";

type Seen = { at: number; text: string };
const MIN = 200;
const KEEP = 1500;
let seen: Seen[] = [];
let lines: string[] = [];
let started = false;

const note = (text: string) => {
  const at = performance.now();
  seen.push({ at, text });
  if (seen.length > 400) seen = seen.filter((s) => at - s.at < KEEP);
};

/** Starts watching once. Safe to call again with another project. */
export function watchStalls(root: () => string | undefined) {
  if (started) return;
  started = true;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: { invoke: (...a: unknown[]) => Promise<unknown> } }).__TAURI_INTERNALS__;
  if (internals) {
    const original = internals.invoke.bind(internals);
    internals.invoke = (cmd, ...rest) => {
      const begun = performance.now();
      note(`invoke ${String(cmd)}`);
      const done = original(cmd, ...rest);
      done.finally(() => note(`done ${String(cmd)} after ${Math.round(performance.now() - begun)} ms`)).catch(() => {});
      return done;
    };
  }
  const dispatch = window.dispatchEvent.bind(window);
  window.dispatchEvent = (event: Event) => {
    if (event.type.startsWith("brisa:")) note(`event ${event.type}`);
    return dispatch(event);
  };
  let last = performance.now();
  const tick = (now: number) => {
    const gap = now - last;
    last = now;
    if (gap > MIN) {
      const recent = seen.filter((s) => now - s.at < KEEP + gap).map((s) => `  ${Math.round(s.at - now)} ms  ${s.text}`);
      lines.push(`${new Date().toLocaleTimeString()}  frame took ${Math.round(gap)} ms\n${recent.join("\n")}`);
      lines = lines.slice(-100);
      const where = root();
      // The folder may not exist yet; the file tree hides it, so read the file in a terminal.
      if (where) void createPath(where, where, ".brisa", true).catch(() => {}).then(() => writeFile(`${where}/.brisa/stalls.txt`, lines.join("\n\n"))).catch((e) => console.error("stalls.txt", e));
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
