/** Which projects are running something in their terminals, shown or not. */
import { useSyncExternalStore } from "react";
import { ptyJobs, ptyPorts } from "./backend";
import { previewEnabled, trackPreview } from "./preview/enabled";
import { setPorts } from "./preview/servers";
import { setting } from "./settings/store";
import { isTyping } from "./typing";

/** Commands by project folder. A project with nothing running is left out. */
export type Jobs = ReadonlyMap<string, string[]>;

const EVERY = 1000;
/** While the window is hidden, where nobody sees the difference. */
const HIDDEN = 5000;
const pause = () => (globalThis.document?.hidden ? HIDDEN : EVERY);
/** Project folder by terminal id. */
const terminals = new Map<string, string>();
/** Terminal id by card, see `cardKey`. */
const cards = new Map<string, string>();
const cardKey = (root: string, card: string) => `${root}\n${card}`;
const listeners = new Set<() => void>();
let jobs: Jobs = new Map();
/** The last answer, by terminal id. */
let last: Record<string, string> = {};
/** What the listeners were last told. */
let told = "[]";
let timer: ReturnType<typeof setTimeout> | undefined;
let asking = false;

export function byProject(owners: ReadonlyMap<string, string>, running: Record<string, string>): Jobs {
  const found = new Map<string, string[]>();
  for (const [id, root] of owners) {
    if (running[id]) found.set(root, [...(found.get(root) ?? []), running[id]]);
  }
  return found;
}

function publish() {
  // By terminal, as a command can move between two terminals of one project.
  const next = JSON.stringify([...terminals.keys()].flatMap((id) => (last[id] ? [[id, last[id]]] : [])));
  if (next === told) return;
  told = next;
  jobs = byProject(terminals, last);
  listeners.forEach((listener) => listener());
}

async function poll() {
  timer = undefined;
  // Looking at terminals can wait while someone types.
  if (isTyping()) {
    timer = setTimeout(poll, EVERY);
    return;
  }
  asking = true;
  // Ports are only read with the setting on and while some open project has the preview on.
  const detect = setting("preview.detectPorts");
  const reading = detect && [...terminals.values()].some(previewEnabled);
  const [running, ports] = await Promise.all([
    ptyJobs().catch(() => ({})),
    reading ? ptyPorts().catch((): Record<string, number[]> => ({})) : Promise.resolve<Record<string, number[]>>({}),
  ]);
  last = running;
  // A terminal that listens on nothing is told so, to drop the ports it had.
  for (const [key, id] of cards) {
    const [root, card] = key.split("\n");
    if (terminals.has(id)) setPorts(root, card, detect && previewEnabled(root) ? ports[id] ?? [] : []);
  }
  asking = false;
  publish();
  if (terminals.size) timer = setTimeout(poll, pause());
}

globalThis.document?.addEventListener("visibilitychange", () => {
  if (document.hidden || !timer) return;
  clearTimeout(timer);
  void poll();
});

/** Follows a terminal of `root`, shown in `card`, until the returned function is called. */
export function watchJobs(id: string, root: string, card: string) {
  terminals.set(id, root);
  const untrack = trackPreview(root);
  cards.set(cardKey(root, card), id);
  if (!timer && !asking) timer = setTimeout(poll, EVERY);
  return () => {
    untrack();
    setPorts(root, card, []);
    terminals.delete(id);
    if (cards.get(cardKey(root, card)) === id) cards.delete(cardKey(root, card));
    // Closing a terminal or a project clears its mark at once.
    publish();
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useJobs = () => useSyncExternalStore(subscribe, () => jobs);

/** What the terminal in a card is running, if it is a terminal and busy. */
export const useTerminalJob = (root: string, card: string) =>
  useSyncExternalStore(subscribe, (): string | undefined => last[cards.get(cardKey(root, card)) ?? ""]);

/** Whether any terminal of the project is running something, by the last look. */
export const projectBusy = (root: string) => jobs.has(root);
