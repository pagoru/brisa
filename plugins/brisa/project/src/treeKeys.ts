/** What a key does in the file tree, as in IntelliJ. No DOM here. */

/** A row on screen, from top to bottom. The first is the project folder, or the only folder shown. */
export type Row = { path: string; dir: boolean; open: boolean };

export type Move = { select: string; range?: boolean } | { open: string } | { close: string } | { file: string };

/** The first row is open unless it was closed, so that is what is kept among the open folders. */
const closed = (path: string) => `closed:${path}`;

export const isOpen = (expanded: ReadonlySet<string>, top: string, path: string) =>
  path === top ? !expanded.has(closed(path)) : expanded.has(path);

export function setOpen(expanded: Set<string>, top: string, path: string, open: boolean) {
  const kept = path === top ? closed(path) : path;
  if (open === (path !== top)) expanded.add(kept);
  else expanded.delete(kept);
}

type Pressed = { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean };

/** Delete, or Cmd+Backspace: to the Trash. */
export const isDelete = (e: Pressed) =>
  !e.shiftKey && !e.altKey && !e.ctrlKey && (e.key === "Delete" || (e.key === "Backspace" && e.metaKey));

/** The keys that act on a file that was just clicked, though its editor took the focus: cut, copy, paste and delete. */
export const onClicked = (e: Pressed, mac: boolean) =>
  isDelete(e) || ((mac ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey && ["x", "c", "v"].includes(e.key.toLowerCase()));

const inside = (folder: string, path: string) => path.startsWith(`${folder}/`);

/** The row of the closest folder that holds a path, or -1. */
const folderOf = (rows: Row[], path: string) => rows.reduce((found, row, i) => (inside(row.path, path) ? i : found), -1);

/** `undefined`: not a key of the tree. `null`: one that has nothing to do here. */
export function treeMove(rows: Row[], selected: string, key: string, shift = false): Move | null | undefined {
  if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "Enter"].includes(key)) return undefined;
  if (shift && key !== "ArrowUp" && key !== "ArrowDown") return undefined;
  if (!rows.length) return null;
  let at = rows.findIndex((row) => row.path === selected);
  // Out of sight, inside a closed folder: the folder stands for it.
  if (at < 0) at = folderOf(rows, selected);
  const go = (to: number): Move | null => (rows[to] && to !== at ? { select: rows[to].path, ...(shift && { range: true }) } : null);
  if (key === "Home") return go(0);
  if (key === "End") return go(rows.length - 1);
  if (at < 0) return key === "Enter" ? null : { select: rows[0].path };

  const row = rows[at];
  if (key === "ArrowUp") return go(at - 1);
  if (key === "ArrowDown") return go(at + 1);
  if (key === "Enter") return !row.dir ? { file: row.path } : row.open ? { close: row.path } : { open: row.path };
  if (key === "ArrowRight") {
    if (!row.dir) return null;
    if (!row.open) return { open: row.path };
    return rows[at + 1] && inside(row.path, rows[at + 1].path) ? go(at + 1) : null;
  }
  if (row.dir && row.open) return { close: row.path };
  return go(folderOf(rows, row.path));
}
