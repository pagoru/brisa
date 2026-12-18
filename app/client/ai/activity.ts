/** What inline completion has done since Brisa started, for the AI card. Kept in memory only: it holds the user's code. */

/** `waiting` has no answer yet; `empty` is an answer with nothing to add; `ignored` was shown and then typed over or dismissed. */
export type Outcome = "waiting" | "shown" | "accepted" | "ignored" | "empty" | "cancelled" | "failed";
export type Suggestion = {
  id: number;
  /** When it was asked, as `Date.now()`. */
  at: number;
  path: string;
  model: string;
  outcome: Outcome;
  /** From asking to the answer. */
  ms?: number;
  text?: string;
  error?: string;
};

const KEPT = 100;
let next = 0;
let list: Suggestion[] = [];
const watchers = new Set<() => void>();

function set(now: Suggestion[]) {
  list = now;
  watchers.forEach((watcher) => watcher());
}

/** Newest first. A new list after each change. */
export const suggestions = () => list;
export const watchSuggestions = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
export const clearSuggestions = () => set(list.filter((s) => s.outcome === "waiting"));

const change = (id: number, to: Partial<Suggestion>) => set(list.map((s) => (s.id === id ? { ...s, ...to } : s)));

/** Follows one question from here to its end. */
export function begin(path: string, model: string, clock = () => performance.now()) {
  const id = ++next;
  const start = clock();
  set([{ id, at: Date.now(), path, model, outcome: "waiting" as Outcome }, ...list].slice(0, KEPT));
  const ms = () => Math.round(clock() - start);
  return {
    answered: (text: string) => change(id, { outcome: text ? "shown" : "empty", text, ms: ms() }),
    cancelled: () => change(id, { outcome: "cancelled" }),
    failed: (error: unknown) => change(id, { outcome: "failed", error: String(error), ms: ms() }),
    /** What became of the text on screen. */
    used: (accepted: boolean) => change(id, { outcome: accepted ? "accepted" : "ignored" }),
  };
}
export type Followed = ReturnType<typeof begin>;

/** Over the questions Ollama answered; the ones that typing cancelled say nothing of its speed. */
export function summary(all: Suggestion[]) {
  const answered = all.filter((s) => s.ms !== undefined && s.outcome !== "failed");
  const times = answered.map((s) => s.ms!).sort((a, b) => a - b);
  const shown = answered.filter((s) => s.outcome !== "empty");
  return {
    answered: answered.length,
    cancelled: all.filter((s) => s.outcome === "cancelled").length,
    failed: all.filter((s) => s.outcome === "failed").length,
    shown: shown.length,
    accepted: shown.filter((s) => s.outcome === "accepted").length,
    average: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : undefined,
    fastest: times[0],
    slowest: times.at(-1),
  };
}

export const duration = (ms: number | undefined) =>
  ms === undefined ? "–" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
