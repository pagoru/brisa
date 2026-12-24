/** GitHub Actions runs of the history's commits: how each one ended, and the link to it. */
import { invoke } from "@brisa/parts/invoke";
import { useEffect, useState } from "react";
import { whenQuiet } from "@brisa/parts/typing";

export type Run = { sha: string; name: string; status: string; conclusion: string; url: string; at: string };
export type Mark = "gray" | "green" | "red" | "yellow";

/** Matches the workflow file icons: not run or queued is gray, passed green, failed red, running yellow. */
export function markOf(run: Pick<Run, "status" | "conclusion">): Mark {
  if (run.status !== "completed") return run.status === "queued" || run.status === "waiting" ? "gray" : "yellow";
  if (run.conclusion === "success") return "green";
  if (["failure", "timed_out", "startup_failure", "action_required"].includes(run.conclusion)) return "red";
  return "gray";
}

/** The words of a run's tooltip. */
export const wordsOf = (run: Pick<Run, "status" | "conclusion">) =>
  run.status === "completed" ? run.conclusion.replace(/_/g, " ") || "completed" : run.status.replace(/_/g, " ");

/** Failed first, then running, then queued, then passed; each group keeps its order. */
export function worstFirst<T extends Pick<Run, "status" | "conclusion">>(runs: T[]): T[] {
  const rank = { red: 0, yellow: 1, gray: 2, green: 3 };
  return [...runs].sort((a, b) => rank[markOf(a)] - rank[markOf(b)]);
}

/** Runs by commit hash, the newest of each workflow only. */
export function byCommit(runs: Run[]) {
  const found = new Map<string, Run[]>();
  for (const run of [...runs].sort((a, b) => b.at.localeCompare(a.at))) {
    const list = found.get(run.sha) ?? [];
    if (!list.some((r) => r.name === run.name)) list.push(run);
    found.set(run.sha, list);
  }
  return found;
}

const SLOW_MS = 5 * 60_000;
const FAST_MS = 20_000;
const cache = new Map<string, Run[]>();

/**
 * The runs of a project, cached per project so the history shows them at once. Fetched when it opens
 * and when the window comes back, and every 20 seconds only while something is still running (every
 * 5 minutes otherwise). Waits for typing to stop. Nothing happens while `active` is false.
 */
export function useRuns(root: string, active: boolean, limit: number) {
  const [runs, setRuns] = useState<Run[]>(() => cache.get(root) ?? []);
  useEffect(() => {
    setRuns(cache.get(root) ?? []);
    if (!active) return;
    let stale = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      clearTimeout(timer);
      whenQuiet(`runs:${root}`, () => {
        invoke<Run[]>("git_runs", { root, limit }).then(
          (found) => {
            if (stale) return;
            if (JSON.stringify(found) !== JSON.stringify(cache.get(root))) {
              cache.set(root, found);
              setRuns(found);
            }
            timer = setTimeout(load, found.some((r) => r.status !== "completed") ? FAST_MS : SLOW_MS);
          },
          () => !stale && (timer = setTimeout(load, SLOW_MS)),
        );
      });
    };
    const focus = () => !document.hidden && load();
    load();
    window.addEventListener("focus", focus);
    return () => {
      stale = true;
      clearTimeout(timer);
      window.removeEventListener("focus", focus);
    };
  }, [root, active, limit]);
  return runs;
}
