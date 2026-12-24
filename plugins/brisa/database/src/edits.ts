/** Changes to the rows of a table that are not sent yet. */
import type { Cell, Change } from "@brisa/parts/database/api";

/** `before` is the whole old value, when the grid only had its start. */
export type Edit = { value: string | null; before?: string };
/** By what tells the row apart, then by column. */
export type Edits = Readonly<Record<string, Readonly<Record<string, Edit>>>>;

/** With a value that is the old one again, there is no change. */
export function edited(all: Edits, row: string, column: string, old: Cell, edit?: Edit): Edits {
  const same = !edit || edit.value === (edit.before ?? (typeof old === "object" && old ? undefined : old));
  const { [column]: _, ...cells } = all[row] ?? {};
  const next = same ? cells : { ...cells, [column]: edit };
  const { [row]: __, ...rest } = all;
  return Object.keys(next).length ? { ...rest, [row]: next } : rest;
}

export const changes = (all: Edits): Change[] =>
  Object.entries(all).map(([key, cells]) => ({ key, cells: Object.entries(cells).map(([column, edit]) => ({ column, ...edit })) }));

/** As `12 changes in 3 rows`. */
export function counted(all: Edits) {
  const rows = Object.keys(all).length;
  const cells = Object.values(all).reduce((sum, row) => sum + Object.keys(row).length, 0);
  return `${cells} ${cells === 1 ? "change" : "changes"}${rows > 1 ? ` in ${rows} rows` : ""}`;
}

/** A text field turns every line break into `\n`. This gives them back as they were. */
export const withBreaks = (text: string, old: string) => (/\r\n/.test(old) && !/(^|[^\r])\n/.test(old) ? text.replace(/\r?\n/g, "\r\n") : text);
