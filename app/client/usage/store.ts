/** Asks the app for the computer's usage, once for the whole window, while something shows it. */
import { useSyncExternalStore } from "react";
import { invoke } from "../invoke";
import { onSettings, setting } from "../settings/store";
import { runOfTerminal } from "../runs";
import { type Found, type Machine, type Moment, named, type Program, remembered, type Sample } from "./data";
import { stopWaits } from "./waits";

export type Usage = { machine: Machine; samples: Sample[]; programs: Program[]; /** What each of Brisa's used, by its id. */ history: Map<string, Moment[]> };
type Answer = { machine: Machine; samples: Sample[]; programs: Found[] };

/** The longest time the card shows. */
export const KEPT_MS = 60 * 60_000;

let usage: Usage | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let turn = 0;
let root = "";
const listeners = new Set<() => void>();

async function read(mine: number) {
  const since = usage?.samples.at(-1)?.at ?? 0;
  const answer = await invoke<Answer>("usage_read", { root, since }).catch(() => undefined);
  if (mine !== turn) return;
  if (answer) {
    const from = Date.now() - KEPT_MS;
    const programs = named(answer.programs, root, runOfTerminal);
    const at = answer.samples.at(-1)?.at;
    const history = at ? remembered(usage?.history ?? new Map(), programs, at, from) : usage?.history ?? new Map();
    usage = { machine: answer.machine, programs, history, samples: [...(usage?.samples ?? []), ...answer.samples].filter((it) => it.at >= from) };
    listeners.forEach((listener) => listener());
  }
  timer = setTimeout(() => void read(mine), Number(setting("usage.interval")) * 1000);
}
function restart() {
  clearTimeout(timer);
  const mine = ++turn;
  if (listeners.size && setting("usage.enabled")) return void read(mine);
  if (!usage || setting("usage.enabled")) return;
  usage = undefined;
  stopWaits();
  void invoke("usage_stop").catch(() => {});
}
let interval = "";
onSettings(() => {
  const now = `${setting("usage.enabled")} ${setting("usage.interval")}`;
  if (now === interval) return;
  interval = now;
  restart();
});
/** The shown project, whose disk counts. */
export function measureFor(project: string) {
  if (project === root) return;
  root = project;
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
/** For plugins: what the computer uses now, and hearing when that changes, which is what makes it measure. */
export const onUsage = subscribe;
export const usageNow = () => usage;
export const useUsage = () => useSyncExternalStore(subscribe, () => usage);
