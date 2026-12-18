/**
 * Merges the scheme files of two computers (docs/sync/). The core hands them over as one JSON object,
 * file name to text, which is also how the repository keeps them: schemes.json.
 */
import { changedAt, same, type Fetched } from "../sync/merge";

type Files = Record<string, string>;

/** The same rule as `valid_name` in app/core/src/schemes.rs, so a file it would refuse never gets there. */
export const validName = (name: string) =>
  /^[\p{L}\p{N}_][\p{L}\p{N} _.-]*\.json$/u.test(name) && new TextEncoder().encode(name).length <= 200;

/** `null` when the text is not an object. What is not a scheme file is left out. */
export function readFiles(text: string | null): Files | null {
  if (!text?.trim()) return {};
  try {
    const value = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    return Object.fromEntries(Object.entries(value).filter(([name, it]) => validName(name) && typeof it === "string")) as Files;
  } catch {
    return null;
  }
}

/** Written as the core writes it, so equal files are equal texts. */
export const writeFiles = (files: Files) =>
  JSON.stringify(Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2) + "\n";

export type Merged = { kind: "merged"; text: string | null } | { kind: "broken" };

export function mergeSchemes({ local, base, theirs, first, ourChanges, theirChanges }: Fetched): Merged {
  const here = readFiles(local);
  const there = readFiles(theirs);
  if (here === null || there === null) return { kind: "broken" };
  if (theirs === null) return { kind: "merged", text: local };
  // A first time also when the repository was synced before it held schemes: nothing may be taken as deleted.
  const before = first || base === null ? undefined : readFiles(base) ?? {};
  const result: Files = {};
  for (const name of new Set([...Object.keys(here), ...Object.keys(there)])) {
    const [ours, other] = [here[name], there[name]];
    let takeTheirs: boolean;
    if (same(ours, other)) takeTheirs = false;
    else if (!before) {
      takeTheirs = other !== undefined;
      // Two schemes that happen to share a name: both stay.
      if (ours !== undefined && other !== undefined) result[spare(name, { ...here, ...there, ...result })] = ours;
    } else if (same(ours, before[name])) takeTheirs = true;
    else if (same(other, before[name])) takeTheirs = false;
    else takeTheirs = changedAt(name, theirChanges) >= changedAt(name, ourChanges);
    const winner = takeTheirs ? other : ours;
    if (winner !== undefined) result[name] = winner;
  }
  // No folder of schemes anywhere: nothing to write.
  if (local === null && !Object.keys(result).length) return { kind: "merged", text: null };
  return { kind: "merged", text: writeFiles(result) };
}

function spare(name: string, taken: Files) {
  for (let n = 2; ; n++) {
    const next = name.replace(/\.json$/, ` ${n}.json`);
    if (!(next in taken)) return next;
  }
}
