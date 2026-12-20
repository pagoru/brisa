/** How failures, values and sorting read in the cards. */
import type { Cell, Connection, Failure, Schema } from "./api";
import { KEYWORDS } from "../editor/sqlText";

/** A command fails with a `Failure`; anything else is a bug or a lost backend, shown as it is. */
export const failure = (e: unknown): Failure =>
  e && typeof e === "object" && "kind" in e ? e as Failure : { kind: "message", message: String(e) };

export function said(f: Failure): string {
  if (f.kind === "hostKey") return `The SSH host ${f.host} is not known.`;
  if (f.kind === "writes") return "This may change the database.";
  if (f.kind === "cancelled") return "Cancelled.";
  return f.message;
}

/** A value in the grid, on one line. Bytes may be all there: two digits each, after `0x`. */
export function cellText(cell: Cell) {
  if (cell === null) return "NULL";
  if (typeof cell === "string") return cell.replace(/\r\n|[\r\n]/g, "↵");
  const all = cell.binary && cell.text.length === 2 + 2 * cell.size;
  return `${cell.text.replace(/\r\n|[\r\n]/g, "↵")}${all ? "" : "…"}`;
}

/** A column in SQL, in backticks only when it needs them. */
export const quoted = (column: string) =>
  /^[a-z_][\w$]*$/i.test(column) && !KEYWORDS.includes(column.toUpperCase()) ? column : `\`${column.replaceAll("`", "``")}\``;

export type Sort = { column: string; descending: boolean };

/** The columns that an `ORDER BY` names, for the arrows in the header. An expression shows none. */
export function sorts(order: string): Sort[] {
  const found: Sort[] = [];
  // Between backticks a comma is part of the name.
  for (const part of order.match(/(?:`(?:[^`]|``)*`|[^,`])+/g) ?? []) {
    const [, name, way] = /^\s*(`(?:[^`]|``)+`|[\w$\u0080-\uffff]+)(?:\s+(asc|desc))?\s*$/i.exec(part) ?? [];
    if (!name) return [];
    found.push({ column: name[0] === "`" ? name.slice(1, -1).replaceAll("``", "`") : name, descending: way?.toLowerCase() === "desc" });
  }
  return found;
}

/** Ascending, descending, then as the table comes. */
export function nextOrder(order: string, column: string): string {
  const all = sorts(order);
  const now = all.length === 1 && all[0].column.toLowerCase() === column.toLowerCase() ? all[0] : undefined;
  return now?.descending ? "" : now ? `${quoted(column)} desc` : quoted(column);
}

/** Whether a database shows in the tree. The server's own do not, unless asked for. */
export const isShown = (c: Connection, { name, system }: Schema) =>
  !!c.shown?.includes(name) || (!c.hidden?.includes(name) && (!system || c.database === name));

/** `rows` is an estimate of the server. */
export const about = (rows: number) =>
  rows < 1000 ? `~${rows}` : rows < 1e6 ? `~${Math.round(rows / 1000)}k` : `~${(rows / 1e6).toFixed(1)}M`;
