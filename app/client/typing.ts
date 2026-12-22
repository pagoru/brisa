/**
 * One shared signal for "someone is typing". Every background job asks it before it works, so that the
 * editor, its completion and its type info are the only thing busy while code is written.
 * Setting: `editor.pauseWhileTyping`.
 */
import { setting } from "./settings/store";

/** Quiet time after the last key before background work may run again. */
export const IDLE_MS = 700;

let last = 0;
let typing = false;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Where the last key went, so that a view can tell its own typing from the rest. */
let target: EventTarget | null = null;
const listeners = new Set<(typing: boolean) => void>();
/** Work that came up while typing, by name: asking again replaces the earlier one. */
const waiting = new Map<string, () => void>();

const enabled = () => setting("editor.pauseWhileTyping");
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Fn"]);

function set(next: boolean) {
  if (typing === next) return;
  typing = next;
  listeners.forEach((listener) => listener(next));
  if (!next) release();
}

/** Lets a frame through between two held-back jobs. */
const BETWEEN_MS = 16;
let releasing: ReturnType<typeof setTimeout> | undefined;

/** Runs what waited, one job at a time. The next key press keeps the rest waiting for the next pause. */
function release() {
  clearTimeout(releasing);
  releasing = undefined;
  if (isTyping()) return;
  const [first] = waiting;
  if (!first) return;
  waiting.delete(first[0]);
  // Before the job, so that one that fails does not hold up the others.
  if (waiting.size) releasing = setTimeout(release, BETWEEN_MS);
  first[1]();
}

/** Called for each key press or text input. */
export function typed(at: EventTarget | null = null, now = Date.now()) {
  last = now;
  target = at;
  clearTimeout(timer);
  if (!enabled()) return;
  set(true);
  timer = setTimeout(() => set(false), IDLE_MS);
}

/** Whether a key was pressed in the last moment, and background work should keep out of the way. */
export const isTyping = () => typing && enabled();
export const lastTarget = () => target;
export const sinceTyped = () => Date.now() - last;

/** Calls `listener` when typing starts or stops. Returns the function that stops listening. */
export function onTyping(listener: (typing: boolean) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Resolves at once when nobody is typing, else after the typing stops. */
export const whenIdle = () => (isTyping() ? new Promise<void>((done) => void waiting.set(`idle:${Math.random()}`, done)) : Promise.resolve());

/**
 * Runs `fn` now, or after the typing stops. Missed calls with the same `key` run once, the last one,
 * so a burst of file changes becomes one refresh.
 */
export function whenQuiet(key: string, fn: () => void) {
  if (!isTyping()) {
    // An earlier call may still wait for its turn: this one replaces it.
    waiting.delete(key);
    return fn();
  }
  waiting.set(key, fn);
}

/** Starts listening to the keyboard of the window. Returns the function that stops it. */
export function watchTyping() {
  const key = (e: KeyboardEvent) => {
    if (!MODIFIERS.has(e.key)) typed(e.target);
  };
  const input = (e: Event) => typed(e.target);
  window.addEventListener("keydown", key, true);
  window.addEventListener("beforeinput", input, true);
  window.addEventListener("compositionupdate", input, true);
  return () => {
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("beforeinput", input, true);
    window.removeEventListener("compositionupdate", input, true);
  };
}
