import { useState } from "react";

const all = new Map<string, unknown>();

/** State that a look at another issue does not lose: it is there again with the same `key`, until it is set to `undefined`. */
export function useKept<T>(key: string) {
  const [value, setValue] = useState(() => all.get(key) as T | undefined);
  /** A function gets what is there now, for a change made after waiting. */
  const keep = (next: T | undefined | ((now: T | undefined) => T | undefined)) => {
    const value = typeof next === "function" ? (next as (now: T | undefined) => T | undefined)(all.get(key) as T | undefined) : next;
    if (value === undefined) all.delete(key);
    else all.set(key, value);
    setValue(value);
  };
  return [value, keep] as const;
}
