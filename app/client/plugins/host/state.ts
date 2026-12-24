/** Values that components follow. What `brisa.state` gives, and everything else that is a `State` in the API. */
import { useSyncExternalStore } from "react";
import type { Off, State } from "../api/brisa";

export type { Off, State };

const changes = new Set<() => void>();
/** Calls `listener` when any state of a plugin changes: what plugins draw on the code may have read it. */
export function onAnyState(listener: () => void): Off {
  changes.add(listener);
  return () => void changes.delete(listener);
}

export function createState<T>(first: T, keep?: (value: T) => void): State<T> {
  let now = first;
  const listeners = new Set<(now: T) => void>();
  const get = () => now;
  const set = (next: T) => {
    if (Object.is(next, now)) return;
    now = next;
    keep?.(next);
    [...listeners].forEach((listener) => listener(next));
    changes.forEach((listener) => listener());
  };
  const onChange = (run: (now: T) => void): Off => {
    listeners.add(run);
    return () => void listeners.delete(run);
  };
  return { get, set, update: (change) => set(change(now)), onChange };
}

/** A state of Brisa itself: `read` looks at it now, and `follow` says when it may have changed. */
export function stateOf<T>(read: () => T, follow: (changed: () => void) => Off, write?: (value: T) => void): State<T> {
  const get = read;
  const set = (next: T) => {
    if (!write) throw new Error("This can be read, but not set");
    write(next);
  };
  const onChange = (run: (now: T) => void): Off => {
    let last = read();
    return follow(() => {
      const now = read();
      if (Object.is(now, last)) return;
      last = now;
      run(now);
    });
  };
  return { get, set, update: (change) => set(change(read())), onChange };
}

/** Draws the component again when the value changes. */
export const useValue = <T,>(state: State<T>): T => useSyncExternalStore(state.onChange, state.get);
