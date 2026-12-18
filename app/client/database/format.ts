/** How failures, values and sorting read in the cards. */
import type { Cell, Failure, Order } from "./api";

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

/** Ascending, descending, then as the table comes. */
export function nextOrder(order: Order | null, column: string): Order | null {
  if (order?.column !== column) return { column, descending: false };
  return order.descending ? null : { column, descending: true };
}

/** `rows` is an estimate of the server. */
export const about = (rows: number) =>
  rows < 1000 ? `~${rows}` : rows < 1e6 ? `~${Math.round(rows / 1000)}k` : `~${(rows / 1e6).toFixed(1)}M`;
