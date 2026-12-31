/** Replace in Files: what goes where. No DOM here. */
import type { Match, Start } from "../backend";

export const CHANGED = "Files changed since the search. Nothing was replaced.";

/** The text of a file with its matches replaced. Its line endings stay, as only what was found is touched. */
export function replaced(text: string, matches: Match[]) {
  const starts = [0];
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  let end = text.length;
  let after = "";
  // From the last one, so the earlier places stay put.
  for (const { line, column, swap } of [...matches].sort((a, b) => b.line - a.line || b.column - a.column)) {
    const start = (starts[line - 1] ?? Infinity) + column;
    if (!swap || !text.startsWith(swap.from, start) || start + swap.from.length > end) throw new Error(CHANGED);
    after = swap.to + text.slice(start + swap.from.length, end) + after;
    end = start;
  }
  return text.slice(0, end) + after;
}

/** Tells a match from the others also in the next search, unless what is replaced moves it. */
export const keyOf = ({ path, line, column, swap, found }: Match) => JSON.stringify([path, line, column, swap?.from ?? found]);

/** Where a match is once `done` are replaced. */
export function moved(match: Match, done: Match[]): Match {
  const before = done.filter((it) => it.path === match.path && it.line === match.line && it.column < match.column);
  return { ...match, column: before.reduce((at, { swap }) => at + swap!.to.length - swap!.from.length, match.column) };
}

/** The end of the last match of the list once `done` are replaced: from there on nothing was seen yet. */
export function startAfter(matches: Match[], done: Match[]): Start {
  const last = matches.at(-1)!;
  const { path, line, column } = moved(last, done);
  return { path, line, column: column + (done.includes(last) ? last.swap!.to : last.swap!.from).length };
}

/** Whether two searches found the same, so that what is on screen is what will be replaced. */
export const sameMatches = (a: Match[], b: Match[]) => JSON.stringify(a) === JSON.stringify(b);

const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export const amount = (matches: Match[]) =>
  `${count(matches.length, "match", "matches")} in ${count(new Set(matches.map((m) => m.path)).size, "file", "files")}`;
