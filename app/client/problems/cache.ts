/** Problems are kept in `.brisa/problems.json`, so a project shows them at once when it opens. */
import { loadCache, saveCache } from "../backend";
import { whenQuiet } from "../typing";
import { onProblems, type Problem, seed } from "./store";

const NAME = "problems";
const loaded = new Set<string>();
const written = new Map<string, string>();
const timers = new Map<string, number>();
const latest = new Map<string, Map<string, Problem[]>>();

/** Shows what was saved for `root`, until the scan replaces it. */
export async function loadProblems(root: string) {
  try {
    const text = await loadCache(root, NAME);
    if (text) {
      const files = new Map(Object.entries(JSON.parse(text) as Record<string, Problem[]>));
      written.set(root, text);
      seed(root, files);
    }
  } catch {
    // A missing or broken copy only means the scan starts from nothing.
  }
  loaded.add(root);
}

function write(root: string) {
  const files = latest.get(root);
  if (!files || !loaded.has(root)) return;
  const text = JSON.stringify(Object.fromEntries(files));
  if (text === written.get(root)) return;
  written.set(root, text);
  saveCache(root, NAME, text).catch(() => written.delete(root));
}

/** Writes now, and forgets the project. */
export function flushProblems(root: string) {
  clearTimeout(timers.get(root));
  timers.delete(root);
  write(root);
  latest.delete(root);
  loaded.delete(root);
  written.delete(root);
}

// A write waits a moment after the last change, and for a pause in typing.
onProblems((root, files) => {
  latest.set(root, files);
  if (!loaded.has(root) || timers.has(root)) return;
  timers.set(root, window.setTimeout(() => {
    timers.delete(root);
    whenQuiet(`problems-cache:${root}`, () => write(root));
  }, 3000));
});
