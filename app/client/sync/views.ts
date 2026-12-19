/**
 * The global views that follow the user between computers (docs/views.md), one file in the sync repository:
 * `views-synced.json`, an object from view id to view. Pure functions; the store is in views/store.ts.
 */
import type { View } from "../views/store";
import { changedAt, same, type Fetched } from "./merge";

export type Map = Record<string, Omit<View, "id" | "synced">>;

/** Both sides changed a view. `kept` is the one now in use, `other` the one that was not taken. */
export type ViewConflict = { id: string; name: string; kept: View; other: View; winner: "here" | "repository" };

const isView = (value: unknown): value is Omit<View, "id"> => {
  const v = value as Record<string, unknown>;
  return typeof v === "object" && v !== null && typeof v.name === "string" && typeof v.icon === "string" && typeof v.grid === "object" && v.grid !== null;
};

/** `null` when the text is not a JSON object. Entries that are not views are dropped. */
export function readViews(text: string | null): Map | null {
  if (!text?.trim()) return {};
  try {
    const value = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    return Object.fromEntries(Object.entries(value).filter(([, entry]) => isView(entry))) as Map;
  } catch {
    return null;
  }
}

export const writeViews = (map: Map) => JSON.stringify(map, null, 2) + "\n";

export const toMap = (views: View[]): Map =>
  Object.fromEntries(views.map(({ id, synced: _, ...rest }) => [id, rest]));

export const fromMap = (map: Map): View[] => Object.entries(map).map(([id, view]) => ({ ...view, id, synced: true }));

export type Merged =
  | { kind: "merged"; text: string | null; conflicts: ViewConflict[] }
  /** One of the two files is not a JSON object; sync of the views waits. */
  | { kind: "broken" };

/** Three-way merge per view. Both sides changing the same one: the newer change wins, and it is noted. */
export function mergeViews({ local, base, theirs, first, ourChanges, theirChanges }: Fetched): Merged {
  const here = readViews(local);
  const there = readViews(theirs);
  if (here === null || there === null) return { kind: "broken" };
  if (theirs === null) return { kind: "merged", text: local, conflicts: [] };
  // A first time also when the repository was synced before it held views: nothing may be taken as deleted.
  const before = first || base === null ? undefined : readViews(base) ?? {};
  const result: Map = {};
  const conflicts: ViewConflict[] = [];
  for (const id of new Set([...Object.keys(here), ...Object.keys(there)])) {
    const [ours, other] = [here[id], there[id]];
    let takeTheirs: boolean;
    if (same(ours, other)) takeTheirs = false;
    else if (!before) takeTheirs = other !== undefined;
    else if (same(ours, before[id])) takeTheirs = true;
    else if (same(other, before[id])) takeTheirs = false;
    else takeTheirs = changedAt(id, theirChanges) >= changedAt(id, ourChanges);
    const winner = takeTheirs ? other : ours;
    if (winner !== undefined) result[id] = winner;
    // Both are views and they differ, and neither side only followed the other.
    if (ours && other && !same(ours, other) && (!before || (!same(ours, before[id]) && !same(other, before[id])))) {
      const [kept, rest] = takeTheirs ? [other, ours] : [ours, other];
      conflicts.push({
        id,
        name: kept.name,
        kept: { ...kept, id },
        other: { ...rest, id },
        winner: takeTheirs ? "repository" : "here",
      });
    }
  }
  if (local === null && !Object.keys(result).length) return { kind: "merged", text: null, conflicts: [] };
  return { kind: "merged", text: writeViews(result), conflicts };
}
