/** Asks the app for the computer's usage, once for the whole window, while something shows it. */
import { useSyncExternalStore } from "react";
import { invoke } from "../invoke";
import { onSettings, setting } from "../settings/store";
import type { Machine, Program, Sample } from "./data";

export type Usage = { machine: Machine; samples: Sample[]; programs: Program[] };
type Answer = { machine: Machine; samples: Sample[]; programs: Program[] };

/** The longest time the card shows. */
export const KEPT_MS = 60 * 60_000;

let usage: Usage | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let turn = 0;
const listeners = new Set<() => void>();

async function read(mine: number) {
  const since = usage?.samples.at(-1)?.at ?? 0;
  const answer = await invoke<Answer>("usage_read", { since }).catch(() => undefined);
  if (mine !== turn) return;
  if (answer) {
    const from = Date.now() - KEPT_MS;
    usage = { ...answer, samples: [...(usage?.samples ?? []), ...answer.samples].filter((it) => it.at >= from) };
    listeners.forEach((listener) => listener());
  }
  timer = setTimeout(() => void read(mine), Number(setting("usage.interval")) * 1000);
}
function restart() {
  clearTimeout(timer);
  const mine = ++turn;
  if (listeners.size && setting("usage.enabled")) void read(mine);
}
let interval = "";
onSettings(() => {
  const now = `${setting("usage.enabled")} ${setting("usage.interval")}`;
  if (now === interval) return;
  interval = now;
  restart();
});
/** Forgets what was read and reads it all again. */
export function reread() {
  usage = undefined;
  restart();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) restart();
  return () => {
    listeners.delete(listener);
    if (!listeners.size) restart();
  };
}
export const useUsage = () => useSyncExternalStore(subscribe, () => usage);
