/**
 * Remembers who uses a symbol, so asking again costs nothing. A change to a file drops only the answers
 * it can alter: those that found something in it, and those whose names appear in its new text.
 */
import type { Usages } from "./usages.ts";

export type Entry = {
  result: Usages;
  /** Every file where TypeScript found the symbol, imports and re-exports included. */
  files: Set<string>;
  /** Every spelling of the symbol met on the way, as an alias (`a as b`) changes it. */
  names: Set<string>;
};

export class UsageCache {
  private entries = new Map<string, Entry>();
  /** The stamp of every file when the answers were last checked. */
  private seen = new Map<string, string>();

  get(key: string) {
    return this.entries.get(key);
  }

  set(key: string, entry: Entry) {
    this.entries.set(key, entry);
  }

  get size() {
    return this.entries.size;
  }

  clear() {
    this.entries.clear();
    this.seen.clear();
  }

  /** Takes the current stamp of every file, and forgets the answers that the changed ones can alter. */
  update(stamps: Map<string, string>, read: (file: string) => string | undefined) {
    const changed = [...stamps].filter(([file, stamp]) => this.seen.get(file) !== stamp).map(([file]) => file);
    for (const file of this.seen.keys()) if (!stamps.has(file)) changed.push(file);
    this.seen = new Map(stamps);
    if (!this.entries.size || !changed.length) return;
    for (const file of changed) {
      const text = stamps.has(file) ? read(file) ?? "" : "";
      for (const [key, { files, names }] of this.entries) {
        if (files.has(file) || [...names].some((name) => text.includes(name))) this.entries.delete(key);
      }
    }
  }
}
