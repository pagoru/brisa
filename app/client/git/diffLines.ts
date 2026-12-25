/** The text of a diff in lines and pieces, for `diffColors.ts`. */
import type { Span } from "../find/highlightLine";
import type { Hunk } from "./api";

/** `alone`: what is under it loses its colors, such as a string that is HTML. */
export type Mark = { from: number; to: number; className: string; alone?: boolean };
export type Lines = Span[][];

/** Cuts the text into lines, and each into pieces with the classes of the marks over them. Later marks go inside. */
export function paint(text: string, marks: Mark[]): Lines {
  const cuts = new Set([0, text.length]);
  const starts = new Map<number, number[]>();
  const ends = new Map<number, number[]>();
  const at = (map: Map<number, number[]>, key: number, i: number) => {
    cuts.add(key);
    map.get(key)?.push(i) ?? map.set(key, [i]);
  };
  marks.forEach(({ from, to }, i) => {
    if (to <= from) return;
    at(starts, from, i);
    at(ends, to, i);
  });
  const lines: Lines = [[]];
  const on = new Set<number>();
  const points = [...cuts].sort((a, b) => a - b);
  points.forEach((from, n) => {
    ends.get(from)?.forEach((i) => on.delete(i));
    starts.get(from)?.forEach((i) => on.add(i));
    const to = points[n + 1];
    if (to === undefined) return;
    const over = [...on].sort((a, b) => a - b);
    const className = over.slice(Math.max(0, over.map((i) => !!marks[i].alone).lastIndexOf(true))).map((i) => marks[i].className).filter(Boolean).join(" ");
    text.slice(from, to).split("\n").forEach((piece, i) => {
      if (i) lines.push([]);
      if (piece) lines[lines.length - 1].push({ text: piece, className });
    });
  });
  return lines;
}

/** Only the lines of the hunks, each at its number; the rest are empty. */
export function sparse(hunks: Hunk[], side: "+" | "-"): string {
  const lines: string[] = [];
  for (const hunk of hunks) {
    let at = side === "+" ? hunk.new_start : hunk.old_start;
    for (const line of hunk.lines) if (line === "" || line[0] === " " || line[0] === side) lines[at++ - 1] = line.slice(1);
  }
  return Array.from(lines, (line) => line ?? "").join("\n");
}
