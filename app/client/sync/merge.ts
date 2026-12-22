/** Merges settings.json setting by setting. No UI and no disk here. See docs/sync/merging.md. */
import { parse as parseJson } from "jsonc-parser";
import { migrate } from "../settings/migrations";
import { edit, parse, type Problem } from "../settings/parse";
import type { Key } from "../settings/schema";

/** One commit's change to settings.json; `time` is in seconds. */
export type Change = { time: number; before: string | null; after: string | null };

/** What `sync_fetch` in app/core found. */
export type Fetched = {
  local: string | null;
  base: string | null;
  theirs: string | null;
  head: string | null;
  first: boolean;
  ourChanges: Change[];
  theirChanges: Change[];
};

/** Both sides changed a setting. `undefined` is a setting left at its default. */
export type Conflict = { key: string; kept: unknown; other: unknown; winner: "here" | "repository" };

export type Merged =
  /** `text` is `null` when neither side has a file. */
  | { kind: "merged"; text: string | null; conflicts: Conflict[] }
  /** The repository's file is not applied. */
  | { kind: "invalid"; problems: Problem[] }
  /** This computer's file is not valid JSON; sync waits. */
  | { kind: "broken" };

type Values = Record<string, unknown>;

export const valuesOf = (text: string | null): Values => (text && parseJson(text, [], { allowTrailingComma: true })) || {};

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Problems that keep an incoming file from being applied. Unknown names and notes are fine. */
export function incomingProblems(text: string) {
  const { problems, broken } = parse(text);
  return broken ? problems : problems.filter((problem) => !problem.unknown && !problem.note);
}

export const changedAt = (key: string, changes: Change[]) =>
  Math.max(0, ...changes.filter((c) => !same(flat(valuesOf(c.before))[key], flat(valuesOf(c.after))[key])).map((c) => c.time));

const current = (text: string | null) => (text === null ? null : migrate(text).text);
const currentChanges = (changes: Change[]) =>
  changes.map((it) => ({ ...it, before: current(it.before), after: current(it.after) }));

const versionIn = (text: string | null) => Number(valuesOf(text).version) || 1;

const COLORS = "appearance.projectColors" satisfies Key;

/** Where a conflict's or a change's value is: a setting, or one project of the project colors. */
export const pathOf = (key: string): Key | [Key, string] =>
  key.startsWith(`${COLORS}.`) ? [COLORS, key.slice(COLORS.length + 1)] : (key as Key);

/** Each project's colors count as a setting of their own, so two computers can change different projects. */
function flat({ [COLORS]: colors, ...rest }: Values): Values {
  if (typeof colors !== "object" || colors === null) return rest;
  return { ...rest, ...Object.fromEntries(Object.entries(colors).map(([name, value]) => [`${COLORS}.${name}`, value])) };
}

/** Every side is migrated first, so that a renamed setting is the same one on both. */
export function merge(found: Fetched): Merged {
  const { first } = found;
  const [local, base, theirs] = [current(found.local), current(found.base), current(found.theirs)];
  const [ourChanges, theirChanges] = [currentChanges(found.ourChanges), currentChanges(found.theirChanges)];
  if (local !== null && parse(local).broken) return { kind: "broken" };
  if (theirs === null) return { kind: "merged", text: local, conflicts: [] };
  const problems = incomingProblems(theirs);
  if (problems.length > 0) return { kind: "invalid", problems };

  // Nothing of ours to keep: take the file as it is, comments included.
  if (!local?.trim() || (!first && local === base)) return { kind: "merged", text: theirs, conflicts: [] };

  const here = flat(valuesOf(local));
  const there = flat(valuesOf(theirs));
  const before = first ? {} : flat(valuesOf(base));
  const conflicts: Conflict[] = [];
  let text = local;

  // The newer of both, never a conflict.
  if (versionIn(theirs) > versionIn(local)) text = edit(text, "version", versionIn(theirs));

  for (const key of new Set([...Object.keys(here), ...Object.keys(there), ...Object.keys(before)])) {
    if (key === "version") continue;
    const ours = here[key];
    const other = there[key];
    if (same(ours, other)) continue;
    let takeTheirs: boolean;
    if (first) {
      takeTheirs = other !== undefined;
      if (ours !== undefined && other !== undefined) {
        conflicts.push({ key, kept: other, other: ours, winner: "repository" });
      }
    } else if (same(ours, before[key])) {
      takeTheirs = true;
    } else if (same(other, before[key])) {
      takeTheirs = false;
    } else {
      takeTheirs = changedAt(key, theirChanges) >= changedAt(key, ourChanges);
      conflicts.push(
        takeTheirs
          ? { key, kept: other, other: ours, winner: "repository" }
          : { key, kept: ours, other, winner: "here" },
      );
    }
    if (takeTheirs) text = edit(text, pathOf(key), other);
  }
  return { kind: "merged", text, conflicts };
}
