import { changeRows } from "@brisa/parts/git/changeTree";

/**
 * The files under `base` as rows of a folder tree that starts inside it. All paths are full ones,
 * but for a folder row's, which is relative to `base`. Folders in `closed` hide their content.
 */
export const requestRows = (files: string[], base: string, closed: Iterable<string>) => {
  const inside = (path: string) => path.startsWith(`${base}/`);
  const relative = (path: string) => path.slice(base.length + 1);
  return changeRows(files.filter(inside).map((full) => ({ path: relative(full), full })), new Set([...closed].filter(inside).map(relative)));
};
