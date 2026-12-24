/**
 * The cells that are chosen in a grid: areas with a corner that stays and one that moves, as in a spreadsheet.
 * Rows go by a name of their own, so an area keeps its rows when they are read again.
 */
export type Spot = { row: string; column: number };
/** Whole rows and columns stay whole, also when there are more. */
export type Kind = "cells" | "rows" | "columns";
/** With `on` false it takes its cells out of those before. */
export type Area = { kind: Kind; on: boolean; anchor: Spot; head: Spot };
export type Chosen = readonly Area[];
export type Place = { row: number; column: number };
export type Step = "up" | "down" | "left" | "right" | "pageUp" | "pageDown" | "start" | "end" | "first" | "last";

type Box = { top: number; bottom: number; left: number; right: number };
const PAGE = 15;

export class Field {
  private places: Map<string, number>;
  constructor(readonly ids: readonly string[], readonly columns: number) {
    this.places = new Map(ids.map((id, i) => [id, i]));
  }

  /** `undefined` once its rows are gone. */
  private box({ kind, anchor, head }: Area): Box | undefined {
    const last = this.ids.length - 1;
    const [a, b] = kind === "columns" ? [0, last] : [this.places.get(anchor.row), this.places.get(head.row)];
    const [c, d] = kind === "rows" ? [0, this.columns - 1] : [anchor.column, head.column];
    if (a === undefined || b === undefined || last < 0 || Math.max(c, d) >= this.columns) return;
    return { top: Math.min(a, b), bottom: Math.max(a, b), left: Math.min(c, d), right: Math.max(c, d) };
  }

  /** For each row a `1` or `0` for each column, or nothing at all. The last area over a cell decides. */
  masks(chosen: Chosen): string[] {
    const boxes = chosen.flatMap((area) => {
      const box = this.box(area);
      return box ? [{ ...box, on: area.on }] : [];
    });
    // Rows under the same areas are alike.
    const known = new Map<string, string>();
    return this.ids.map((_, row) => {
      const over = boxes.flatMap((box, i) => (box.top <= row && row <= box.bottom ? [i] : []));
      const key = over.join();
      let mask = known.get(key);
      if (mask === undefined) {
        const cells = new Array<string>(this.columns).fill("0");
        for (const i of over) cells.fill(boxes[i].on ? "1" : "0", boxes[i].left, boxes[i].right + 1);
        mask = cells.includes("1") ? cells.join("") : "";
        known.set(key, mask);
      }
      return mask;
    });
  }

  /** Whether all cells of such an area are chosen. */
  private full(chosen: Chosen, area: Area) {
    const box = this.box(area);
    if (!box) return false;
    return this.masks(chosen).slice(box.top, box.bottom + 1).every((mask) => mask && !mask.slice(box.left, box.right + 1).includes("0"));
  }

  /** After a click. `extend` moves the last area to there; `add` keeps the others, and takes out what was chosen. */
  click(chosen: Chosen, kind: Kind, spot: Spot, { extend, add }: { extend: boolean; add: boolean }): Chosen {
    const last = chosen.at(-1);
    if (extend && last && this.box(last)) return add ? [...chosen.slice(0, -1), { ...last, kind, head: spot }] : [{ ...last, kind, on: true, head: spot }];
    const area: Area = { kind, on: true, anchor: spot, head: spot };
    return add ? [...chosen, { ...area, on: !this.full(chosen, area) }] : [area];
  }

  all(): Chosen {
    if (!this.ids.length || !this.columns) return [];
    return [{ kind: "columns", on: true, anchor: { row: this.ids[0], column: 0 }, head: { row: this.ids[0], column: this.columns - 1 } }];
  }

  /** Where the keys go on from. */
  head(chosen: Chosen): Place | undefined {
    const last = chosen.at(-1);
    const row = last && this.places.get(last.head.row);
    return row === undefined || last!.head.column >= this.columns ? undefined : { row, column: last!.head.column };
  }

  /** After a key. `extend` moves the edge that is not the anchor's, so the way back makes it smaller. */
  step(chosen: Chosen, step: Step, extend: boolean): Chosen {
    if (!this.ids.length || !this.columns) return chosen;
    const last = chosen.at(-1);
    const from = this.head(chosen);
    if (!last || !from) return [{ kind: "cells", on: true, anchor: { row: this.ids[0], column: 0 }, head: { row: this.ids[0], column: 0 } }];
    const row = { up: from.row - 1, down: from.row + 1, pageUp: from.row - PAGE, pageDown: from.row + PAGE, first: 0, last: Infinity }[step as "up"] ?? from.row;
    const column = { left: from.column - 1, right: from.column + 1, start: 0, end: Infinity }[step as "left"] ?? from.column;
    const spot = {
      row: this.ids[Math.max(0, Math.min(this.ids.length - 1, row))],
      column: Math.max(0, Math.min(this.columns - 1, column)),
    };
    if (extend) return [...chosen.slice(0, -1), { ...last, head: spot }];
    // Along a row it goes into its cells, and up or down to the next whole one. The same for a column.
    const across = ["left", "right", "start", "end"].includes(step);
    const kind = (last.kind === "rows" && !across) || (last.kind === "columns" && across) ? last.kind : "cells";
    const inside = last.kind !== "cells" && kind === "cells";
    const at = !inside ? spot : last.kind === "rows" ? { row: last.head.row, column: step === "end" ? spot.column : 0 } : { row: step === "last" ? spot.row : this.ids[0], column: last.head.column };
    return [{ kind, on: true, anchor: at, head: at }];
  }
}

export type Picked = { row: number; columns: number[] }[];

export const picked = (masks: string[]): Picked =>
  masks.flatMap((mask, row) => (mask ? [{ row, columns: [...mask].flatMap((on, i) => (on === "1" ? [i] : [])) }] : []));

/** As `3 rows`, or `5 cells` when some row is not whole. */
export function counted(all: Picked, columns: number) {
  const cells = all.reduce((sum, row) => sum + row.columns.length, 0);
  const [count, name] = cells === all.length * columns ? [all.length, "row"] : [cells, "cell"];
  return `${count} ${name}${count === 1 ? "" : "s"}`;
}

/** Two columns with the same rows in both, as a JSON object needs. */
export const arePairs = (all: Picked) => all.length > 0 && all.every(({ columns }) => columns.length === 2 && columns.join() === all[0].columns.join());
