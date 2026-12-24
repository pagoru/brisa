/** Line-level difference between two texts, for the change markers in the editor gutter. */

/** Lines `from`..`to` (0-based, end exclusive) of the new text replace `oldFrom`..`oldTo` of the old one. */
export type Hunk = { oldFrom: number; oldTo: number; from: number; to: number };

/** Above this many cells the middle is reported as one changed block, so a huge edit stays cheap. */
const LIMIT = 4_000_000;

export function lineDiff(before: string[], after: string[]): Hunk[] {
  let start = 0;
  const shortest = Math.min(before.length, after.length);
  while (start < shortest && before[start] === after[start]) start++;
  let end = 0;
  while (end < shortest - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  const a = before.slice(start, before.length - end);
  const b = after.slice(start, after.length - end);
  if (a.length === 0 && b.length === 0) return [];
  const hunks: Hunk[] = [];
  const push = (oldFrom: number, oldTo: number, from: number, to: number) => {
    if (oldFrom === oldTo && from === to) return;
    hunks.push({ oldFrom: start + oldFrom, oldTo: start + oldTo, from: start + from, to: start + to });
  };
  if (a.length === 0 || b.length === 0 || a.length * b.length > LIMIT) {
    push(0, a.length, 0, b.length);
    return hunks;
  }
  // Longest common subsequence, filled from the end so the walk below goes forward.
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  let openA = 0;
  let openB = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push(openA, i, openB, j);
      i++;
      j++;
      openA = i;
      openB = j;
    } else if (j < b.length && (i === a.length || table[i * width + j + 1] >= table[(i + 1) * width + j])) j++;
    else i++;
  }
  push(openA, i, openB, j);
  return hunks;
}

export type Marker = "added" | "modified" | "deleted";

export const kindOf = (hunk: Hunk): Marker => (hunk.to === hunk.from ? "deleted" : hunk.oldTo === hunk.oldFrom ? "added" : "modified");

export const splitLines = (text: string) => (text === "" ? [] : text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n"));

export const sameHunk = (a: Hunk, b: Hunk) => a.from === b.from && a.to === b.to && a.oldFrom === b.oldFrom && a.oldTo === b.oldTo;

/**
 * The change whose marker is at a line (0-based) of a text with `lines` lines. The mark of removed lines sits between
 * two lines, so it also counts from the end of the line above it: `low` says that the place is there.
 */
export const hunkAt = (hunks: Hunk[], line: number, lines: number, low = false) =>
  hunks.find((h) => (h.to > h.from ? line >= h.from && line < h.to : line === h.from || (line === h.from - 1 && (low || h.from >= lines))));
