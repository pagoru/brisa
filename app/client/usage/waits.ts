/**
 * When the window took long to answer a key or a click, and in which panel. The web view tells it by itself
 * (Event Timing), so nothing runs while it answers fast. Older ones, such as macOS before 26.2, do not tell.
 */
import type { DockviewApi } from "dockview-react";
import { useSyncExternalStore } from "react";

export type Wait = { at: number; ms: number; what: string };
export type Entry = Pick<PerformanceEntry, "name" | "startTime" | "duration"> & { target?: Node | null };

/** Shorter ones are not felt. */
const LEAST_MS = 50;
export const LONG_MS = 200;
const KEPT = 50;
const KEPT_MS = 60 * 60_000;
/** Events that end at the same redraw waited for the same work. The times are rounded to 8 ms. */
const SAME_MS = 10;

const what = (name: string) => (/^(key|input|beforeinput)/.test(name) ? "Key" : /^(click|mousedown|mouseup|pointerdown|pointerup|dblclick|contextmenu)$/.test(name) ? "Click" : undefined);

/** Adds what the web view told, newest first. `origin` is when the page's clock started. */
export function added(waits: readonly Wait[], entries: Entry[], origin: number, place: (target?: Node | null) => string): Wait[] {
  const list = [...waits];
  for (const entry of entries) {
    const kind = what(entry.name);
    if (!kind || entry.duration < LEAST_MS) continue;
    const at = origin + entry.startTime;
    const end = at + entry.duration;
    const known = list.findIndex((it) => Math.abs(it.at + it.ms - end) <= SAME_MS);
    if (known >= 0 && list[known].ms >= entry.duration) continue;
    const where = place(entry.target);
    const wait = { at, ms: Math.round(entry.duration), what: where ? `${kind} in ${where}` : kind };
    if (known >= 0) list[known] = wait;
    else list.push(wait);
  }
  const newest = Math.max(...list.map((it) => it.at));
  return list.filter((it) => it.at > newest - KEPT_MS).sort((a, b) => b.at - a.at).slice(0, KEPT);
}

type Dock = { current: DockviewApi | null };
/** One for each project that is open. */
const docks = new Set<Dock>();
let waits: Wait[] = [];
let observer: PerformanceObserver | undefined;
const listeners = new Set<() => void>();

const PLACES = [[".settings-backdrop", "Settings"], [".rail", "the rail"], [".titlebar", "the header"], [".status-bar", "the status bar"]] as const;
function place(target?: Node | null) {
  if (!target) return "";
  for (const { current } of docks) {
    const panel = current?.panels.find((it) => it.view.content.element.contains(target));
    if (panel) return panel.title ?? "";
  }
  const element = target instanceof Element ? target : target.parentElement;
  return PLACES.find(([selector]) => element?.closest(selector))?.[1] ?? "";
}

export const tellsWaits = () => typeof PerformanceObserver !== "undefined" && !!PerformanceObserver.supportedEntryTypes?.includes("event");

/** Goes on until `stopWaits`. The answer takes the project's panels out again. */
export function watchWaits(dock: Dock) {
  docks.add(dock);
  observe();
  return () => void docks.delete(dock);
}

function observe() {
  if (observer || !tellsWaits()) return;
  observer = new PerformanceObserver((list) => {
    const next = added(waits, list.getEntries() as Entry[], performance.timeOrigin, place);
    if (next.length === waits.length && next.every((it, n) => it === waits[n])) return;
    waits = next;
    listeners.forEach((listener) => listener());
  });
  // The web view knows this option, TypeScript does not.
  observer.observe({ type: "event", durationThreshold: LEAST_MS } as PerformanceObserverInit);
}

export function stopWaits() {
  observer?.disconnect();
  observer = undefined;
  waits = [];
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useWaits = () => useSyncExternalStore(subscribe, () => waits);
