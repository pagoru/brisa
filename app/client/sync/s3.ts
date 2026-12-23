/**
 * The S3 connections of every project (docs/s3-connections.md), one file in the sync repository: `s3.json`, an object
 * from id to connection. Keys are in it only when the user chose that, encrypted by the app. Pure function; the panel
 * reads the file through the app.
 */
import { changedAt, same, type Fetched } from "./merge";

type Map = Record<string, object>;

/** `null` when the text is not a JSON object. Entries that are not objects are dropped. */
function read(text: string | null): Map | null {
  if (!text?.trim()) return {};
  try {
    const value = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    return Object.fromEntries(Object.entries(value).filter(([, c]) => typeof c === "object" && c !== null && !Array.isArray(c))) as Map;
  } catch {
    return null;
  }
}

export type Merged =
  | { kind: "merged"; text: string | null }
  /** One of the two files is not a JSON object; sync of the connections waits. */
  | { kind: "broken" };

/** Three-way merge per connection. Both sides changing the same one: the newer change wins, whole, with its keys. */
export function mergeS3({ local, base, theirs, first, ourChanges, theirChanges }: Fetched): Merged {
  const here = read(local), there = read(theirs);
  if (here === null || there === null) return { kind: "broken" };
  if (theirs === null) return { kind: "merged", text: local };
  // A first time also when the repository was synced before it held connections: nothing may be taken as deleted.
  const before = first || base === null ? undefined : read(base) ?? {};
  const result: Map = {};
  for (const id of [...new Set([...Object.keys(here), ...Object.keys(there)])].sort()) {
    const [ours, other] = [here[id], there[id]];
    let takeTheirs: boolean;
    if (same(ours, other)) takeTheirs = false;
    else if (!before) takeTheirs = other !== undefined;
    else if (same(ours, before[id])) takeTheirs = true;
    else if (same(other, before[id])) takeTheirs = false;
    else takeTheirs = changedAt(id, theirChanges) >= changedAt(id, ourChanges);
    const winner = takeTheirs ? other : ours;
    if (winner) result[id] = winner;
  }
  if (local === null && !Object.keys(result).length) return { kind: "merged", text: null };
  return { kind: "merged", text: JSON.stringify(result, null, 2) + "\n" };
}
