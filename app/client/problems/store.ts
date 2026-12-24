/** Problems of every source file in a project, by root: filled by the background scan and by the open editors. */
import { useSyncExternalStore } from "react";
import type { Problem as PluginProblem } from "../plugins/api/brisa";

export type Problem = {
  from: number;
  to: number;
  /** From 1. */
  line: number;
  /** From 0. */
  column: number;
  error: boolean;
  message: string;
  code?: number;
};

export type Counts = { errors: number; warnings: number };

/** Problems that plugins find, in the way of the API: by project, then by who found them. */
type Found = { from: string; files: Map<string, PluginProblem[]> };
const found = new Map<string, Map<string, Found>>();

type State = { files: Map<string, Problem[]>; counts: Counts; version: number };

/** What the checks of Brisa found, without what plugins add. */
const states = new Map<string, State>();
/** Both together, which is what the panels show. */
const shown = new Map<string, State>();

const kindOf = (it: PluginProblem) => it.kind === "error";
const asOwn = (it: PluginProblem): Problem => ({ from: 0, to: 0, line: it.range.from.line, column: it.range.from.column - 1, error: kindOf(it), message: it.message });
function show(root: string) {
  const own = stateOf(root), added = found.get(root);
  if (!added?.size) return void shown.delete(root);
  const files = new Map(own.files);
  const counts = { ...own.counts };
  for (const it of added.values()) for (const [path, list] of it.files) {
    files.set(path, [...(files.get(path) ?? []), ...list.map(asOwn)]);
    for (const one of list) kindOf(one) ? counts.errors++ : counts.warnings++;
  }
  shown.set(root, { files, counts, version: (shown.get(root)?.version ?? own.version) + 1 });
}

/** Sets what one check of a plugin found in a project, in place of what it found before. */
export function setPluginProblems(root: string, key: string, files: Map<string, PluginProblem[]>, from: string) {
  const all = found.get(root) ?? new Map<string, Found>();
  if (!files.size && !all.has(key)) return;
  if (files.size) all.set(key, { from, files });
  else all.delete(key);
  found.set(root, all);
  show(root);
  listeners.forEach((l) => l());
}

/** The problems of a project with paths from its folder, as plugins read them. */
export function getProblems(root: string): (PluginProblem & { path: string; from: string })[] {
  const short = (path: string) => (path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path);
  const own = [...stateOf(root).files].flatMap(([path, list]) => list.map((it) => {
    const at = { line: it.line, column: it.column + 1 };
    return { path: short(path), from: "brisa", range: { from: at, to: at }, message: it.message, kind: it.error ? "error" as const : "warning" as const, code: it.code === undefined ? undefined : String(it.code) };
  }));
  const added = [...(found.get(root)?.values() ?? [])].flatMap(({ from, files }) => [...files].flatMap(([path, list]) => list.map((it) => ({ ...it, path: short(path), from }))));
  return [...own, ...added];
}

export const onProblems = (listener: () => void) => subscribe(listener);
const listeners = new Set<() => void>();

const stateOf = (root: string) => {
  let state = states.get(root);
  if (!state) states.set(root, (state = { files: new Map(), counts: { errors: 0, warnings: 0 }, version: 0 }));
  return state;
};

/** Counts and the map are replaced, never changed, so React sees each change. */
function publish(root: string, files: Map<string, Problem[]>) {
  let errors = 0;
  let warnings = 0;
  for (const list of files.values()) for (const p of list) p.error ? errors++ : warnings++;
  const old = stateOf(root);
  states.set(root, { files, counts: { errors, warnings }, version: old.version + 1 });
  show(root);
  listeners.forEach((l) => l());
}

export function setFile(root: string, path: string, problems: Problem[]) {
  const { files } = stateOf(root);
  const old = files.get(path);
  if (!old && !problems.length) return;
  if (old && JSON.stringify(old) === JSON.stringify(problems)) return;
  const next = new Map(files);
  if (problems.length) next.set(path, problems);
  else next.delete(path);
  publish(root, next);
}

/** Shows many files at once, such as the cached problems of a project just opened. Files already known are kept. */
export function setFiles(root: string, found: Map<string, Problem[]>) {
  const next = new Map(stateOf(root).files);
  for (const [path, problems] of found) if (problems.length && !next.has(path)) next.set(path, problems);
  if (next.size !== stateOf(root).files.size) publish(root, next);
}

/** Forgets files that no longer exist. */
export function keepOnly(root: string, paths: Set<string>) {
  const { files } = stateOf(root);
  const next = new Map([...files].filter(([path]) => paths.has(path)));
  if (next.size !== files.size) publish(root, next);
}

export function clearProblems(root: string) {
  if (states.delete(root)) listeners.forEach((l) => l());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

const EMPTY = stateOf("");

export const useProblems = (root: string) =>
  useSyncExternalStore(subscribe, () => shown.get(root) ?? states.get(root) ?? EMPTY);

/** Paths with errors (`true`) or only warnings (`false`), and every folder above them. */
export function marks(root: string, files: Map<string, Problem[]>) {
  const found = new Map<string, boolean>();
  for (const [path, list] of files) {
    const error = list.some((p) => p.error);
    for (let at = path; at.length > root.length; at = at.slice(0, at.lastIndexOf("/"))) {
      found.set(at, (found.get(at) ?? false) || error);
    }
  }
  return found;
}
