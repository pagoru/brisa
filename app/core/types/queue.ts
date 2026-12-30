/**
 * Order of work for the type service, which handles one request at a time.
 * Answers someone is waiting on while typing go first, background checks go last, and a
 * request that a newer one of the same kind replaces is dropped before it costs anything.
 */

/** Lower runs first. Methods not listed here run after the editing ones. */
export const PRIORITY: Record<string, number> = {
  complete: 0,
  importPaths: 0,
  importEdit: 0,
  copiedName: 0,
  pasteImport: 0,
  completionDetails: 0,
  hover: 0,
  signature: 0,
  definition: 0,
  close: 0,
  // A package was just added: its types come before everything else.
  prepare: 0,
  syntax: 0,
  diagnostics: 1,
  colors: 1,
  deprecated: 1,
  // Class names load a package once; the rows of the popup come after what the typing needs.
  classes: 1,
  classCss: 1,
  usages: 2,
  classUses: 2,
  rename: 2,
  refresh: 3,
  sources: 3,
  problems: 3,
  index: 3,
  unused: 3,
  duplicates: 3,
};

/** Only the newest of these per file matters: the editor has moved on from the older ones. */
const REPLACED = new Set(["complete", "importPaths", "hover", "signature", "unused", "duplicates"]);

/** How long background work waits after an editing request. */
export const QUIET_MS = 800;

/** Checks of a whole file: long, and the editing requests must not wait for them (see `interrupt.ts`). */
export const CHECKS = new Set(["diagnostics", "colors", "deprecated"]);

/** `also`: older requests for the same check that this one answers too. */
type Item = { id: number; method: string; path: string; also?: number[] };

export const priorityOf = (method: string) => PRIORITY[method] ?? 2;

export class RequestQueue<T extends Item> {
  private items: T[] = [];
  /** When the last editing request arrived. */
  private lastEditing = 0;

  /** Adds a request and returns the older ones it replaces. */
  push(request: T, now = Date.now()): T[] {
    if (priorityOf(request.method) === 0) this.lastEditing = now;
    if (CHECKS.has(request.method)) {
      // One answer serves every older ask for the same file: a check that was interrupted comes back
      // here, and the editor has usually asked again since.
      const older = this.items.filter((r) => r.method === request.method && r.path === request.path);
      this.items = this.items.filter((r) => !older.includes(r));
      if (older.length) request.also = [...(request.also ?? []), ...older.flatMap((r) => [r.id, ...(r.also ?? [])])];
      this.items.push(request);
      return [];
    }
    if (!REPLACED.has(request.method)) {
      this.items.push(request);
      return [];
    }
    const dropped = this.items.filter((r) => r.method === request.method && r.path === request.path);
    this.items = this.items.filter((r) => !dropped.includes(r));
    this.items.push(request);
    return dropped;
  }

  get size() {
    return this.items.length;
  }

  /**
   * The next request to run, or the milliseconds to wait before background work may run.
   * Within one priority the order of arrival is kept.
   */
  next(now = Date.now()): T | number | undefined {
    let best = -1;
    for (let i = 0; i < this.items.length; i++) {
      if (best < 0 || priorityOf(this.items[i].method) < priorityOf(this.items[best].method)) best = i;
    }
    if (best < 0) return;
    if (priorityOf(this.items[best].method) >= 3) {
      const wait = this.lastEditing + QUIET_MS - now;
      if (wait > 0) return wait;
    }
    return this.items.splice(best, 1)[0];
  }
}
