/** Problems of every source file in a project, by root: filled by the background scan and by the open editors. */
import { useSyncExternalStore } from "react";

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

type State = { files: Map<string, Problem[]>; counts: Counts; version: number };

const states = new Map<string, State>();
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

/** Forgets files that no longer exist. */
export function keepOnly(root: string, paths: Set<string>) {
  const { files } = stateOf(root);
  const next = new Map([...files].filter(([path]) => paths.has(path)));
  if (next.size !== files.size) publish(root, next);
}

/** Fills a project that has no problems yet, from what was saved last time. Fresh results replace it. */
export function seed(root: string, files: Map<string, Problem[]>) {
  const old = stateOf(root).files;
  const next = new Map(files);
  for (const [path, list] of old) next.set(path, list);
  if (next.size) publish(root, next);
}

/** Calls `listener` with the root and its files after each change. */
export function onProblems(listener: (root: string, files: Map<string, Problem[]>) => void) {
  const each = () => states.forEach((state, root) => listener(root, state.files));
  listeners.add(each);
  return () => void listeners.delete(each);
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
  useSyncExternalStore(subscribe, () => states.get(root) ?? EMPTY);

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
