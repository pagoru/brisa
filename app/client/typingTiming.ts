/**
 * Setting `debug.typingTiming`: how long each key press takes to reach the screen, in `.brisa/typing-timing.txt`
 * of the project, with the long tasks of the window and the commands sent to the app while typing.
 * Docs: docs/editor-typing.md.
 */
import { createPath, writeFile } from "./backend";
import { percentile } from "./latency";

const KEPT = 300;
let started = false;

/** Starts once. Safe to call again with another project. */
export function watchTyping(root: () => string | undefined) {
  if (started) return;
  started = true;
  const keys: number[] = [];
  const tasks: string[] = [];
  const commands = new Map<string, number>();
  const internals = (window as unknown as { __TAURI_INTERNALS__?: { invoke: (...a: unknown[]) => Promise<unknown> } }).__TAURI_INTERNALS__;
  if (internals) {
    const original = internals.invoke.bind(internals);
    internals.invoke = (cmd, ...rest) => (commands.set(String(cmd), (commands.get(String(cmd)) ?? 0) + 1), original(cmd, ...rest));
  }
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) tasks.push(`${new Date().toLocaleTimeString()}  long task ${Math.round(e.duration)} ms`);
      tasks.splice(0, Math.max(0, tasks.length - 100));
    }).observe({ entryTypes: ["longtask"] });
  } catch {
    // No long task reports in this webview.
  }
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length > 1) return;
      const begun = performance.now();
      // Two frames: the key is handled, then drawn.
      requestAnimationFrame(() => requestAnimationFrame(() => (keys.push(performance.now() - begun), keys.length > KEPT && keys.shift())));
    },
    true,
  );
  let written = "";
  setInterval(() => {
    const where = root();
    if (!where || !keys.length) return;
    const sorted = [...keys].sort((a, b) => a - b);
    const top = [...commands].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, n]) => `  ${String(n).padStart(6)}  ${name}`);
    const text = [
      `${new Date().toLocaleTimeString()}  last ${keys.length} key presses to the screen: p50 ${Math.round(percentile(sorted, 50))} ms, p95 ${Math.round(percentile(sorted, 95))} ms, max ${Math.round(sorted.at(-1)!)} ms`,
      "",
      "Commands sent to the app since this was turned on:",
      ...top,
      "",
      ...tasks.slice(-50),
    ].join("\n");
    if (text === written) return;
    written = text;
    void createPath(where, where, ".brisa", true).catch(() => {}).then(() => writeFile(`${where}/.brisa/typing-timing.txt`, text)).catch((e) => console.error("typing-timing.txt", e));
  }, 3000);
}
