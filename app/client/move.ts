/** Moving files and folders in the tree: what may be dropped where, and what a move leaves to undo. */
import { within } from "./rename";

export type Move = { from: string; to: string; exists?: boolean; replace?: boolean };
export type MovePlan = { moves: Move[]; merged: string[]; files: number };

/** What is moved as one: a folder takes what is selected inside it along. */
export const dragSet = (paths: string[]) => paths.filter((p) => !paths.some((o) => o !== p && within(p, o)));

const parent = (path: string) => path.slice(0, path.lastIndexOf("/"));

/** Why `items` cannot be dropped into `folder`, or null when they can. */
export function refusal(items: string[], folder: string): string | null {
  if (items.some((item) => within(folder, item))) return "Can't move into itself";
  if (items.every((item) => parent(item) === folder)) return "Already here";
  return null;
}

/** `a.ts` becomes `a copy.ts`, then `a copy 2.ts`, the first not in `taken`. */
export function copyName(name: string, taken: Set<string>) {
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let n = 1; ; n++) {
    const next = `${stem} copy${n > 1 ? ` ${n}` : ""}${ext}`;
    if (!taken.has(next)) return next;
  }
}

/** What was copied of `items`, to trash where it came from: an item whole, unless something in it was skipped. */
export function copied(items: string[], from: string[], skipped: string[]) {
  const plain = (path: string) => path.replaceAll("\\", "/");
  const inside = (path: string, item: string) => within(plain(path), plain(item));
  return items.flatMap((item) => (skipped.some((s) => inside(s, item)) ? from.filter((f) => inside(f, item)) : [item]));
}

/** The moves that put everything back. Files that were replaced are in the Trash and stay there. */
export const inverse = (moves: Move[]): Move[] =>
  moves.map(({ from, to }) => ({ from: to, to: from })).reverse();
