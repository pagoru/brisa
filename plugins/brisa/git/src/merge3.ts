/** Three-way comparison: what each side changed since the common ancestor, in whole lines. */
import { lineDiff, type Hunk } from "@brisa/parts/editor/lineDiff";

export type Side = "left" | "right";
export type Range = { from: number; to: number };
/** Line ranges, 0-based, end exclusive. */
export type Region = {
  /** Which side changed it; `same` when both made the same change. */
  source: Side | "same" | "conflict";
  tone: "added" | "deleted" | "modified" | "conflict";
  base: Range;
  left: Range;
  right: Range;
};

/** `related` is false when there is no common ancestor: then neither side can win by itself. */
export function merge3(base: string[], left: string[], right: string[], related = true): Region[] {
  const all = [
    ...lineDiff(base, left).map((h) => ({ ...h, side: "left" as Side })),
    ...lineDiff(base, right).map((h) => ({ ...h, side: "right" as Side })),
  ].sort((a, b) => a.oldFrom - b.oldFrom || a.oldTo - b.oldTo);
  // Changes that overlap or touch are settled together, as git does.
  const groups: { from: number; to: number; hunks: (Hunk & { side: Side })[] }[] = [];
  for (const hunk of all) {
    const last = groups.at(-1);
    if (last && hunk.oldFrom <= last.to) {
      last.to = Math.max(last.to, hunk.oldTo);
      last.hunks.push(hunk);
    } else groups.push({ from: hunk.oldFrom, to: hunk.oldTo, hunks: [hunk] });
  }
  const shift = { left: 0, right: 0 };
  return groups.map(({ from, to, hunks }) => {
    const range = (side: Side) => {
      const start = from + shift[side];
      for (const h of hunks) if (h.side === side) shift[side] += h.to - h.from - (h.oldTo - h.oldFrom);
      return { from: start, to: to + shift[side] };
    };
    const l = range("left");
    const r = range("right");
    const sides = new Set(hunks.map((h) => h.side));
    const same = left.slice(l.from, l.to).join("\n") === right.slice(r.from, r.to).join("\n");
    const source = sides.size === 1 && related ? hunks[0].side : same ? "same" : "conflict";
    const result = source === "right" ? r : l;
    const tone = source === "conflict" ? "conflict" : from === to ? "added" : result.from === result.to ? "deleted" : "modified";
    return { source, tone, base: { from, to }, left: l, right: r };
  });
}

/** What two versions share, to stand in for a common ancestor that does not exist. */
export function shared(left: string[], right: string[]): string[] {
  const kept: string[] = [];
  let at = 0;
  for (const hunk of lineDiff(left, right)) {
    kept.push(...left.slice(at, hunk.oldFrom));
    at = hunk.oldTo;
  }
  return [...kept, ...left.slice(at)];
}

export type Versions = { base: string | null; ours: string; theirs: string };

/**
 * The versions as lines to compare, and how to write the result back. Every text gets a last line break, so
 * a change at the end is like any other; `restore` leaves it out, and puts back Windows line breaks.
 */
export function prepare({ base, ours, theirs }: Versions) {
  const clean = (text: string) => {
    const unix = text.replace(/\r\n/g, "\n");
    return unix === "" || unix.endsWith("\n") ? unix : `${unix}\n`;
  };
  const left = clean(ours);
  const right = clean(theirs);
  const ends = (text: string) => text === "" || text.endsWith("\n");
  // The side that changed the end of the file wins, as with any other change.
  const ended = base !== null && ends(ours) === ends(base) ? ends(theirs) : ends(ours);
  // As most of its lines end, for a file with both.
  const count = (end: string) => ours.split(end).length - 1;
  const crlf = count("\r\n") * 2 > count("\n");
  return {
    base: base === null ? shared(left.split("\n"), right.split("\n")).join("\n") : clean(base),
    left,
    right,
    restore: (text: string) => {
      const whole = ended ? text : text.replace(/\n$/, "");
      return crlf ? whole.replace(/\n/g, "\r\n") : whole;
    },
  };
}
