/** Rows of a table or a query, and a value on its own below them. */
import { memo, useEffect, useState } from "react";
import { size } from "../http/body";
import { dbCell, type Cell, type Order, type Rows, type Whole } from "./api";
import { cellText, failure, said } from "./format";
import { ask } from "./store";

type Props = {
  id: string;
  /** What the rows were asked with. */
  name: string;
  rows: Rows;
  first?: number;
  order?: Order | null;
  onOrder?: (column: string) => void;
};

const Line = memo(({ cells, row, at, numbers }: { cells: Cell[]; row: number; at: number; numbers: boolean[] }) => (
  <tr>
    <th>{at}</th>
    {cells.map((cell, i) => (
      <td key={i} data-at={`${row} ${i}`} className={cell === null ? "null" : typeof cell === "object" ? "part" : numbers[i] ? "number" : undefined}>
        {cellText(cell)}
      </td>
    ))}
  </tr>
));

export function Grid({ id, name, rows, first = 0, order, onOrder }: Props) {
  const [shown, setShown] = useState<{ title: string; value?: Whole; error?: string }>();
  useEffect(() => setShown(undefined), [rows]);
  const numbers = rows.columns.map((c) => c.number);

  const open = async (target: EventTarget, only: boolean) => {
    const at = (target as Element).closest<HTMLElement>("td")?.dataset.at?.split(" ").map(Number);
    if (!at || (only && typeof rows.rows[at[0]]?.[at[1]] !== "object")) return;
    const cell = rows.rows[at[0]][at[1]];
    if (cell === null) return;
    const title = `${rows.columns[at[1]].name}, row ${first + at[0] + 1}`;
    setShown({ title });
    try {
      const value = await ask(id, dbCell(id, name, at[0], at[1]));
      // Another one may have been clicked since.
      setShown((now) => (now?.title === title ? { title, value } : now));
    } catch (e) {
      setShown({ title, error: said(failure(e)) });
    }
  };

  return (
    <div className="db-grid">
      <div className="db-scroll" onClick={(e) => void open(e.target, true)} onDoubleClick={(e) => void open(e.target, false)}>
        <table>
          <thead>
            <tr>
              <th />
              {rows.columns.map((c, i) => (
                <th key={i} aria-sort={order?.column === c.name ? (order.descending ? "descending" : "ascending") : undefined}>
                  {onOrder ? <button title="Sort" onClick={() => onOrder(c.name)}>{c.name}</button> : c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.rows.map((cells, i) => <Line key={i} cells={cells} row={i} at={first + i + 1} numbers={numbers} />)}
          </tbody>
        </table>
        {!rows.rows.length && <div className="db-note">No rows.</div>}
      </div>
      {shown && (
        <div className="db-value">
          <div className="db-bar">
            <b>{shown.title}</b>
            {shown.value && <span className="hint">{size(shown.value.size)}{shown.value.cut && ", only its start"}</span>}
            <span className="db-gap" />
            {shown.value && <button onClick={() => void navigator.clipboard.writeText(shown.value!.text)}>Copy</button>}
            <button onClick={() => setShown(undefined)}>Close</button>
          </div>
          {shown.error ? <div className="db-error">{shown.error}</div> : <pre>{shown.value?.text ?? "Reading…"}</pre>}
        </div>
      )}
    </div>
  );
}
