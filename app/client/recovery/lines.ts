/** What a recovery copy would change in the file on disk, as a diff to show. */
import type { Diff } from "../git/api";

const AROUND = 3;

/** One hunk from the first to the last line that differs. Good enough to recognize the work by. */
export function changedLines(disk: string, copy: string): Diff {
  const old = disk.split("\n"), now = copy.split("\n");
  let start = 0;
  while (start < old.length && start < now.length && old[start] === now[start]) start++;
  let end = 0;
  while (end < old.length - start && end < now.length - start && old[old.length - 1 - end] === now[now.length - 1 - end]) end++;
  if (start === old.length && start === now.length) return { binary: false, truncated: false, hunks: [] };
  const from = Math.max(0, start - AROUND);
  const lines = [
    ...old.slice(from, start).map((line) => ` ${line}`),
    ...old.slice(start, old.length - end).map((line) => `-${line}`),
    ...now.slice(start, now.length - end).map((line) => `+${line}`),
    ...now.slice(now.length - end, now.length - end + AROUND).map((line) => ` ${line}`),
  ];
  return { binary: false, truncated: false, hunks: [{ key: "copy", old_start: from + 1, new_start: from + 1, lines }] };
}
