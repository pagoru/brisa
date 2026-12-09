/** How long the type service took to answer the editor, to show in Settings > Editor and to find slow spots. */

export type Stat = { count: number; p50: number; p95: number; last: number };

const KEPT = 200;
const samples = new Map<string, number[]>();
const listeners = new Set<() => void>();
let version = 0;

export function percentile(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

/** Round trips of the editing requests, which are the ones someone waits on. */
export const TRACKED = ["complete", "hover", "completionDetails", "syntax", "diagnostics"];

export function record(kind: string, ms: number) {
  if (!TRACKED.includes(kind)) return;
  const list = samples.get(kind) ?? [];
  list.push(ms);
  if (list.length > KEPT) list.shift();
  samples.set(kind, list);
  version++;
  // Slow answers are the ones that make typing feel heavy.
  if (ms > 150) console.debug(`[typing] ${kind} took ${Math.round(ms)} ms`);
  listeners.forEach((listener) => listener());
}

export function stats(): Record<string, Stat> {
  return Object.fromEntries(
    [...samples].map(([kind, list]) => {
      const sorted = [...list].sort((a, b) => a - b);
      return [kind, { count: list.length, p50: percentile(sorted, 50), p95: percentile(sorted, 95), last: list.at(-1)! }];
    }),
  );
}

export const reset = () => (samples.clear(), version++, listeners.forEach((listener) => listener()));
export const latencyVersion = () => version;
export const onLatency = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener));
