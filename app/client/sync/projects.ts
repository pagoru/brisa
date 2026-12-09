/**
 * The project list shared between computers (docs/sync/projects.md): one entry per repository,
 * never a local path. Pure functions; the store is in shared.ts.
 */
import { parse as parseJson, type ParseError } from "jsonc-parser";
import { changedAt, same, type Fetched } from "./merge";

/** What is kept about a project. More fields may come, so unknown ones are kept as they are. */
export type Entry = { name: string };
export type List = Record<string, Entry>;

/** `github.com/owner/name` for any HTTPS or SSH address of a repository, else `null`. */
export function repoKey(address: string): string | null {
  const found = address.trim().match(/^(?:[a-z+]+:\/\/)?(?:[^@/\s]+@)?([^/:\s]+)(?::\d+)?[/:]([^\s]+?)(?:\.git)?\/*$/i);
  if (!found) return null;
  const [, host, path] = found;
  return path.includes("/") && !path.startsWith("/") ? `${host.toLowerCase()}/${path}` : null;
}

/** The address Brisa clones a shared project from. */
export const cloneAddress = (key: string) => `https://${key}.git`;

export const nameOf = (key: string) => key.split("/").pop() ?? key;

/** `null` when the text is not a JSON object. Entries that are not objects are dropped. */
export function readList(text: string | null): List | null {
  if (!text?.trim()) return {};
  const errors: ParseError[] = [];
  const value = parseJson(text, errors, { allowTrailingComma: true });
  if (errors.length > 0 || typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const list: List = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === "$schema" || repoKey(key) !== key || typeof entry !== "object" || entry === null) continue;
    list[key] = { ...(entry as object), name: String((entry as Entry).name ?? nameOf(key)) };
  }
  return list;
}

export const writeList = (list: List) =>
  JSON.stringify(Object.fromEntries(Object.entries(list).sort(([a], [b]) => a.localeCompare(b))), null, 2) + "\n";

export type Merged =
  | { kind: "merged"; text: string | null }
  /** One of the two files is not a JSON object; sync of the list waits. */
  | { kind: "broken" };

/** Three-way merge per repository. Both sides changing the same one: the newer change wins. */
export function mergeProjects({ local, base, theirs, first, ourChanges, theirChanges }: Fetched): Merged {
  const here = readList(local);
  const there = readList(theirs);
  if (here === null || there === null) return { kind: "broken" };
  if (theirs === null) return { kind: "merged", text: local };
  const before = first ? {} : readList(base) ?? {};
  const result: List = {};
  for (const key of new Set([...Object.keys(here), ...Object.keys(there), ...Object.keys(before)])) {
    const [ours, other] = [here[key], there[key]];
    let takeTheirs: boolean;
    if (same(ours, other)) takeTheirs = false;
    else if (first) takeTheirs = other !== undefined;
    else if (same(ours, before[key])) takeTheirs = true;
    else if (same(other, before[key])) takeTheirs = false;
    else takeTheirs = changedAt(key, theirChanges) >= changedAt(key, ourChanges);
    const winner = takeTheirs ? other : ours;
    if (winner) result[key] = winner;
  }
  return { kind: "merged", text: writeList(result) };
}
