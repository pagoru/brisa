/** The rows of Brisa's own panels as plugins change them. */
import type { CSSProperties, ReactNode } from "react";
import type { RowChange, RowInfo } from "../api/brisa";
import { iconFor, toneColor } from "./kit";
import { changes, rowChange, useRegistry } from "./registry";

export type RowLook = RowChange & { style?: CSSProperties };

/** How plugins want a row of a panel to look. Nothing for each row while no plugin changes any. */
export function useRowLook(root: string, panel: string): (id: string, label: string, kind: RowInfo["kind"]) => RowLook | undefined {
  useRegistry();
  if (!changes.any() || !changes.in(root).some(({ it }) => it.panel === panel && it.change.row)) return () => undefined;
  return (id, label, kind) => {
    const change = rowChange(root, panel, { id, label, kind });
    return change && { ...change, style: change.tone ? { color: toneColor(change.tone) } : undefined };
  };
}

export const rowIcon = (look: RowLook | undefined, own: ReactNode) => (look?.icon ? iconFor(look.icon) : own);

/** What a plugin says after the name, and at the right edge. */
export function RowEnd({ look }: { look?: RowLook }) {
  if (!look?.hint && !look?.end) return null;
  return (
    <>
      {look.hint && <span className="hint">{look.hint}</span>}
      {look.end && <span className="hint plugin-row-end">{look.end}</span>}
    </>
  );
}
