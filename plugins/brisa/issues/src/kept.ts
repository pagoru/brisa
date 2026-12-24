import { useState } from "react";

const all = new Map<string, unknown>();

/** State that a look at another issue does not lose: it is there again with the same `key`, until it is set to `undefined`. */
export function useKept<T>(key: string) {
  const [value, setValue] = useState(() => all.get(key) as T | undefined);
  const keep = (next: T | undefined) => {
    if (next === undefined) all.delete(key);
    else all.set(key, next);
    setValue(next);
  };
  return [value, keep] as const;
}
