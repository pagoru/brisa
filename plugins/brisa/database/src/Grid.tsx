/** Rows of a table or a query, and a value on its own below them. */
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { ContextMenu, type MenuAt, type MenuItem } from "@brisa/parts/git/popups";
import { size } from "@brisa/parts/http/body";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { dbCell, dbExport, type Cell, type Format, type Rows, type Whole } from "@brisa/parts/database/api";
import { withBreaks, type Edit, type Edits } from "./edits";
import { cellText, failure, said, sorts, sum } from "@brisa/parts/database/format";
import { arePairs, counted, Field, picked as pickedOf, type Chosen, type Kind, type Spot, type Step } from "./selection";
import { ask } from "./store";

export type Editing = {
  edits: Edits;
  /** Before the first change to a row. Fails when it is gone. */
  hold: (row: string) => Promise<void>;
  /** Without `edit`, the old value stays. */
  change: (row: string, column: string, old: Cell, edit?: Edit) => void;
  /** Someone is typing a value. */
  typing: (now: boolean) => void;
};

type Props = {
  id: string;
  /** What the rows were asked with. */
  name: string;
  rows: Rows;
  /** Changes when they are other rows, not the same read again. */
  page?: unknown;
  first?: number;
  order?: string;
  /** Without a column, as the table comes. */
  onOrder?: (column?: string, descending?: boolean) => void;
  editing?: Editing;
  /** More for the bar below. */
  bar?: ReactNode;
  /** What a value that is not there reads. */
  empty?: string;
  /** Copies rows of this card, instead of asking the connection for them. */
  toText?: (rows: number[], columns: number[][], format: Format) => Promise<string>;
  /** A class for a row. */
  mark?: (row: number) => string;
  /** More for the menu of a cell. */
  more?: (row: number, column: number) => MenuItem[];
  /** The row where the keys are. */
  onCursor?: (row?: number) => void;
};

const FORMATS: Record<Format, string> = { csv: "CSV", tsv: "TSV", json: "JSON array", object: "JSON object", sql: "SQL inserts" };
const FORMAT = "brisa.database.format";
/** The row of a message that is about no value. */
const NOWHERE = -1;
/** What a scroll bar covers, which the end of the table has room for (database.css). */
const BAR = 14;
const NO_PAIRS = "A JSON object takes two columns, with the same rows in both: the first has the keys and the second the values.";

type LineProps = {
  cells: Cell[];
  row: number;
  at: number;
  columns: Rows["columns"];
  edits?: Edits[string];
  /** The column that is being typed in. */
  typing?: number;
  empty: string;
  className?: string;
  /** Which of its cells are chosen. */
  mask: string;
  /** The column where the keys are. */
  cursor?: number;
  /** `back` gives the keys to the grid again. */
  done: (value?: string, back?: boolean) => void;
};

const Line = memo(({ cells, row, at, columns, edits, typing, mask, cursor, done, empty, className }: LineProps) => (
  <tr data-row={row} className={className || undefined}>
    <th className={mask && !mask.includes("0") ? "chosen" : undefined}>{at}</th>
    {cells.map((old, i) => {
      const edit = edits?.[columns[i].name];
      const cell = edit ? edit.value : old;
      const kind = `${cell === null ? "null" : typeof cell === "object" ? "part" : columns[i].number ? "number" : ""}${edit ? " edited" : ""}${cursor === i ? " cursor" : ""}`;
      return (
        <td key={i} data-at={`${row} ${i}`} className={kind} aria-selected={mask[i] === "1"} title={edit ? `Was ${cellText(old)}` : undefined}>
          {cell === null ? empty : cellText(cell)}
          {typing === i && <Input value={typeof cell === "string" ? cell : ""} done={done} />}
        </td>
      );
    })}
  </tr>
));

function Input({ value, done }: { value: string; done: LineProps["done"] }) {
  const over = useRef(false);
  const end = (text?: string, back = false) => {
    if (over.current) return;
    over.current = true;
    // Untouched, a `NULL` is not an empty text.
    done(text === value ? undefined : text, back);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.nativeEvent.isComposing) end(e.currentTarget.value, true);
    else if (e.key === "Escape") end(undefined, true);
  };
  return <input autoFocus spellCheck={false} defaultValue={value} onFocus={(e) => e.currentTarget.select()} onKeyDown={onKey} onBlur={(e) => end(e.currentTarget.value)} />;
}

type Shown = { title: string; row: number; column: number; key?: string; value?: Whole; error?: string; draft?: string };

/** The widths in pixels once a column was dragged, the row numbers' first. Until then each is as wide as its values. */
function useWidths(columns: Rows["columns"]) {
  const table = useRef<HTMLTableElement>(null);
  const names = JSON.stringify(columns.map((c) => c.name));
  const [all, setAll] = useState<{ names: string; widths: number[] }>();
  const widths = all?.names === names ? all.widths : undefined;
  const drag = (e: PointerEvent<HTMLElement>, column: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const start = [...table.current!.tHead!.rows[0].cells].map((th) => th.offsetWidth);
    const move = (to: globalThis.PointerEvent) => {
      const next = [...start];
      next[column] = Math.max(36, Math.round(start[column] + to.clientX - e.clientX));
      setAll({ names, widths: next });
    };
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("lostpointercapture", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("lostpointercapture", stop);
  };
  return { table, widths, drag, reset: () => setAll(undefined) };
}

export function Grid({ id, name, rows, page = rows, first = 0, order = "", onOrder, editing, bar, empty = "NULL", toText, mark: markOf, more, onCursor }: Props) {
  const [chosen, setChosen] = useState<Chosen>([]);
  const scroll = useRef<HTMLDivElement>(null);
  /** The keys moved the cursor, so it has to be in sight. */
  const moved = useRef(false);
  const [format, setFormat] = useState(() => (localStorage.getItem(FORMAT) ?? "csv") as Format);
  const [copied, setCopied] = useState("");
  const [shown, setShown] = useState<Shown>();
  const [input, setInput] = useState<{ key: string; column: number; old: Cell }>();
  const [menu, setMenu] = useState<MenuAt>();
  const { table, widths, drag, reset } = useWidths(rows.columns);
  const sorted = useMemo(() => new Map(sorts(order).map((s) => [s.column.toLowerCase(), s.descending])), [order]);
  // The same for all reads of a page, so a line that did not change is not drawn again.
  const heads = useMemo(() => rows.columns, [JSON.stringify(rows.columns)]);
  useEffect(() => {
    setShown(undefined);
    setInput(undefined);
    setChosen([]);
    // Other rows start at the top.
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [page]);
  /** What a copy could not do is told until the next one, or until something else is chosen. */
  const forget = () => {
    setCopied("");
    setShown((now) => (now?.row === NOWHERE ? undefined : now));
  };
  useEffect(forget, [page, chosen, format]);
  const typing = !!input || shown?.draft !== undefined;
  useEffect(() => editing?.typing(typing), [typing]);

  const cellAt = (target: EventTarget) => {
    const at = (target as Element).closest<HTMLElement>("td")?.dataset.at?.split(" ").map(Number);
    const old = at && rows.rows[at[0]]?.[at[1]];
    if (old === undefined || target instanceof HTMLInputElement) return;
    const [row, column] = at!;
    const head = rows.columns[column];
    const key = rows.keys[row] as string | undefined;
    const edit = key === undefined ? undefined : editing?.edits[key]?.[head.name];
    return { row, column, head, old, key, edit, can: !!editing && key !== undefined && head.editable };
  };
  type At = NonNullable<ReturnType<typeof cellAt>>;

  const hold = async ({ key }: At) => {
    if (!editing!.edits[key!]) await editing!.hold(key!);
  };
  /** The value on its own; with `edit`, to change it there. */
  const open = async (at: At, edit: boolean) => {
    const shown = { title: `${at.head.title ?? at.head.name}, row ${first + at.row + 1}`, row: at.row, column: at.column, key: at.can ? at.key : undefined };
    setShown(shown);
    try {
      if (edit) await hold(at);
      const value: Whole = typeof at.old === "string" || at.old === null
        ? { text: at.old ?? "", size: new TextEncoder().encode(at.old ?? "").length, binary: false, cut: false }
        : await ask(id, dbCell(id, name, at.row, at.column));
      const draft = edit && !value.cut ? at.edit?.value ?? value.text : undefined;
      const error = edit && value.cut ? "This value is too long to edit here." : undefined;
      // Another one may have been clicked since.
      setShown((now) => (now === shown ? { ...shown, value, draft, error } : now));
    } catch (e) {
      setShown((now) => (now === shown ? { ...shown, error: said(failure(e)) } : now));
    }
  };
  const start = async (at: At) => {
    const text = at.edit ? at.edit.value : at.old;
    if ((text && typeof text === "object") || /[\r\n]/.test(text ?? "")) return open(at, true);
    try {
      await hold(at);
      setShown(undefined);
      setInput({ key: at.key!, column: at.column, old: at.old });
    } catch (e) {
      setShown({ title: at.head.title ?? at.head.name, row: at.row, column: at.column, error: said(failure(e)) });
    }
  };
  const set = async (at: At, value: string | null) => {
    try {
      await hold(at);
      editing!.change(at.key!, at.head.name, at.old, { ...at.edit, value });
    } catch (e) {
      setShown({ title: at.head.title ?? at.head.name, row: at.row, column: at.column, error: said(failure(e)) });
    }
  };
  const done = useRef<LineProps["done"]>(() => {});
  done.current = (value, back) => {
    setInput(undefined);
    if (back) scroll.current?.focus({ preventScroll: true });
    if (!input || value === undefined) return;
    const column = rows.columns[input.column].name;
    editing!.change(input.key, column, input.old, { ...editing!.edits[input.key]?.[column], value });
  };
  const finish = useRef<LineProps["done"]>((value, back) => done.current(value, back)).current;
  const accept = () => {
    const { key, column, value, draft } = shown!;
    const row = rows.keys.indexOf(key!);
    const text = withBreaks(draft!, value!.text);
    // Typed over the whole old value, which the grid may only have the start of.
    const old = row < 0 ? { text: "", size: 0, binary: false } : rows.rows[row][column];
    const cut = old !== null && typeof old === "object";
    editing!.change(key!, rows.columns[column].name, old, cut ? { value: text, before: value!.text } : { value: text });
    setShown(undefined);
  };

  const ids = useMemo(() => rows.rows.map((_, i) => rows.keys[i] ?? String(i)), [rows]);
  const field = useMemo(() => new Field(ids, rows.columns.length), [ids, rows.columns.length]);
  const masks = useMemo(() => field.masks(chosen), [field, chosen]);
  const picked = useMemo(() => pickedOf(masks), [masks]);
  const cursor = useMemo(() => field.head(chosen), [field, chosen]);
  useEffect(() => void onCursor?.(cursor?.row), [cursor?.row]);
  /** Of the numbers that are chosen, as they show: with the changes that are not saved. */
  const total = useMemo(() => {
    const cells = picked.flatMap(({ row, columns }) =>
      columns.map((i) => {
        const edit = editing?.edits[rows.keys[row]]?.[rows.columns[i].name];
        return edit ? edit.value : rows.rows[row][i];
      })
    );
    return sum(cells);
  }, [picked, rows, editing?.edits]);
  /** The format does not take what would be copied. */
  const unfit = format === "object" && ids.length > 0 && !(picked.length ? arePairs(picked) : rows.columns.length === 2);
  /** Columns with every cell chosen. */
  const whole = useMemo(() => new Set(rows.columns.flatMap((_, i) => (masks.length && masks.every((mask) => mask[i] === "1") ? [i] : []))), [masks]);
  useEffect(() => {
    if (!moved.current || !cursor) return;
    moved.current = false;
    const box = scroll.current!;
    const line = table.current!.tBodies[0].rows[cursor.row];
    const cell = (chosen.at(-1)!.kind === "columns" ? table.current!.tHead!.rows[0] : line).cells[cursor.column + 1].getBoundingClientRect();
    const view = box.getBoundingClientRect();
    const top = view.top + table.current!.tHead!.offsetHeight;
    const { kind } = chosen.at(-1)!;
    if (kind !== "columns") box.scrollTop += Math.min(0, cell.top - top) || Math.max(0, cell.bottom + BAR - view.top - box.clientHeight);
    if (kind !== "rows") box.scrollLeft += Math.min(0, cell.left - view.left) || Math.max(0, cell.right + BAR - view.left - box.clientWidth);
  }, [cursor]);

  const failed = (e: unknown) => {
    setCopied("");
    setShown({ title: "Copy", row: NOWHERE, column: 0, error: said(failure(e)) });
  };
  const copyCells = async (cells = picked) => {
    const { length } = rows.columns;
    const all = cells.length ? cells : ids.map((_, row) => ({ row, columns: rows.columns.map((_, i) => i) }));
    if (format === "object" && !arePairs(all)) return failed(NO_PAIRS);
    const columns = all.every((row) => row.columns.length === length) ? [] : all.map((row) => row.columns);
    forget();
    setCopied("Copying…");
    try {
      const places = all.map((row) => row.row);
      await writeText(await (toText ? toText(places, columns, format) : ask(id, dbExport(id, name, places, rows.keys.length ? places.map((row) => rows.keys[row]) : [], columns, format))));
      setCopied(`${counted(all, length)} copied`);
    } catch (e) {
      failed(e);
    }
  };
  /** A value as it is, without a format. */
  const copyValue = async (at: At) => {
    try {
      const value = at.edit ? at.edit.value : at.old;
      const found = value !== null && typeof value === "object" ? await ask(id, dbCell(id, name, at.row, at.column)) : undefined;
      if (found?.cut) throw new Error("This value is too long to copy.");
      await writeText(found ? found.text : value as string | null ?? empty);
      setCopied("Value copied");
    } catch (e) {
      failed(e);
    }
  };
  const cellOf = (row: number, column: number) => cellAt(table.current!.tBodies[0].rows[row]?.cells[column + 1] ?? document.body);

  /** What is under the mouse: a cell, a row by its number, a column by its name, or everything by the corner. */
  const spotAt = (target: EventTarget | null): { kind: Kind; spot: Spot } | "all" | undefined => {
    const cell = target instanceof Element ? target.closest<HTMLTableCellElement>("td, th") : null;
    if (!cell || !table.current?.contains(cell)) return;
    const row = cell.closest<HTMLElement>("tr")!.dataset.row;
    if (row !== undefined) {
      const id = ids[Number(row)];
      return id === undefined ? undefined : cell.tagName === "TH" ? { kind: "rows", spot: { row: id, column: 0 } } : { kind: "cells", spot: { row: id, column: cell.cellIndex - 1 } };
    }
    if (cell.cellIndex === 0) return "all";
    // Without rows there is nothing to choose.
    return ids.length ? { kind: "columns", spot: { row: ids[0], column: cell.cellIndex - 1 } } : undefined;
  };
  const onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0 || (e.target as Element).closest("input, .db-resize")) return;
    const at = spotAt(e.target);
    if (!at) return;
    // Else the browser marks text. The focus ends what is typed in a cell.
    e.preventDefault();
    getSelection()?.removeAllRanges();
    scroll.current!.focus({ preventScroll: true });
    if (at === "all") return setChosen(field.all());
    const next = field.click(chosen, at.kind, at.spot, { extend: e.shiftKey, add: e.ctrlKey || e.metaKey });
    setChosen(next);
    const last = next.at(-1)!;
    let head = at.spot;
    const move = (to: globalThis.MouseEvent) => {
      const over = spotAt(to.target);
      if (!over || over === "all") return;
      // From a row number or a name, the mouse may go over the cells.
      const spot = { row: over.kind === "columns" ? head.row : over.spot.row, column: over.kind === "rows" ? head.column : over.spot.column };
      if (spot.row === head.row && spot.column === head.column) return;
      head = spot;
      setChosen([...next.slice(0, -1), { ...last, head }]);
    };
    addEventListener("mousemove", move);
    addEventListener("mouseup", () => removeEventListener("mousemove", move), { once: true });
  };

  const STEPS: Record<string, [Step, Step]> = {
    ArrowUp: ["up", "first"],
    ArrowDown: ["down", "last"],
    ArrowLeft: ["left", "start"],
    ArrowRight: ["right", "end"],
    PageUp: ["pageUp", "pageUp"],
    PageDown: ["pageDown", "pageDown"],
    Home: ["start", "first"],
    End: ["end", "last"],
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.altKey) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const step = STEPS[e.key];
    if (step) {
      moved.current = true;
      setChosen(field.step(chosen, step[mod ? 1 : 0], e.shiftKey));
    } else if (mod && !e.shiftKey && key === "a") setChosen(field.all());
    else if (mod && !e.shiftKey && key === "c" && picked.length) {
      const one = picked.length === 1 && picked[0].columns.length === 1 && cellOf(picked[0].row, picked[0].columns[0]);
      void (one ? copyValue(one) : copyCells());
    } else if (!mod && !e.shiftKey && (key === "enter" || key === "f2") && cursor) {
      const at = cellOf(cursor.row, cursor.column);
      if (at?.can) void start(at);
      else if (at && at.old !== null) void open(at, false);
    } else if (key === "escape" && chosen.length) setChosen([]);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const onMenu = (e: MouseEvent) => {
    const at = spotAt(e.target);
    if (!at || (e.target as Element).closest("input")) return;
    e.preventDefault();
    // A click outside of what is chosen chooses that.
    let cells = picked;
    if (at !== "all") {
      const only = field.click([], at.kind, at.spot, { extend: false, add: false });
      const wanted = pickedOf(field.masks(only));
      const inside = wanted.every(({ row, columns }) => columns.every((i) => masks[row]?.[i] === "1"));
      if (!inside) {
        setChosen(only);
        cells = wanted;
      }
    } else {
      setChosen(field.all());
      cells = pickedOf(field.masks(field.all()));
    }
    const copy = { label: `Copy ${counted(cells, rows.columns.length)} as ${FORMATS[format]}`, disabled: !cells.length, run: () => void copyCells(cells) };
    const items: MenuItem[] = [copy];
    const cell = cellAt(e.target);
    const head = at !== "all" && at.kind === "columns" ? rows.columns[at.spot.column] : undefined;
    if (cell) {
      items.push({ label: "Copy Value", run: () => void copyValue(cell) });
      if (editing) {
        items.push(
          "separator",
          { label: "Edit", disabled: !cell.can, hint: "Enter", run: () => void start(cell) },
          { label: `Set to ${empty}`, disabled: !cell.can, run: () => void set(cell, null) },
          { label: "Set to Empty Text", disabled: !cell.can, run: () => void set(cell, "") },
          { label: "Undo Change", disabled: !cell.edit, run: () => editing.change(cell.key!, cell.head.name, cell.old) },
        );
      }
    }
    if (cell && more) items.push("separator", ...more(cell.row, cell.column));
    if (head && onOrder) {
      const now = sorted.get(head.name.toLowerCase());
      const mark = (on: boolean) => (on ? "✓" : undefined);
      items.unshift(
        { label: "Sort Ascending", hint: mark(now === false), run: () => onOrder(head.name) },
        { label: "Sort Descending", hint: mark(now === true), run: () => onOrder(head.name, true) },
        { label: "Do Not Sort", hint: mark(!order.trim()), run: () => onOrder() },
        "separator",
      );
    }
    setMenu({ x: e.clientX, y: e.clientY, items });
  };
  const onClick = (e: MouseEvent) => {
    if (e.shiftKey || e.ctrlKey || e.metaKey) return;
    const at = cellAt(e.target);
    if (at && !at.edit && at.old && typeof at.old === "object") void open(at, false);
  };
  const onDoubleClick = (e: MouseEvent) => {
    const at = cellAt(e.target);
    if (at?.can) void start(at);
    else if (at && at.old !== null) void open(at, false);
  };

  return (
    <div className="db-grid">
      <div ref={scroll} className="db-scroll db-cells" tabIndex={0} onKeyDown={onKey} onMouseDown={onMouseDown} onClick={onClick} onDoubleClick={onDoubleClick} onContextMenu={onMenu}>
        <table ref={table} className={widths && "fixed"} style={widths && { width: widths.reduce((a, b) => a + b, 0) }}>
          {widths && <colgroup>{widths.map((width, i) => <col key={i} style={{ width }} />)}</colgroup>}
          <thead>
            <tr>
              <th title="Select everything" />
              {rows.columns.map((c, i) => {
                const down = sorted.get(c.name.toLowerCase());
                return (
                  <th key={i} title={c.title ?? c.name} data-column={i} className={whole.has(i) ? "chosen" : undefined} aria-sort={!onOrder || down === undefined ? undefined : down ? "descending" : "ascending"}>
                    {c.title ?? c.name}
                    {c.hint && <span className="hint">{c.hint}</span>}
                    <span className="db-resize" title="Drag to resize, double click for automatic widths" onPointerDown={(e) => drag(e, i + 1)} onDoubleClick={reset} />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.rows.map((cells, i) => (
              <Line
                key={ids[i]}
                empty={empty}
                className={markOf?.(i)}
                mask={masks[i]}
                cursor={cursor?.row === i ? cursor.column : undefined}
                cells={cells}
                row={i}
                at={first + i + 1}
                columns={heads}
                edits={editing?.edits[rows.keys[i]]}
                typing={input && input.key === rows.keys[i] ? input.column : undefined}
                done={finish}
              />
            ))}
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
            {shown.draft !== undefined
              ? <button className="main" onClick={accept}>OK</button>
              : (
                <>
                  {shown.value && shown.key !== undefined && !shown.value.cut && (
                    <button
                      onClick={() => {
                        const at = cellAt(table.current!.tBodies[0].rows[rows.keys.indexOf(shown.key!)]?.cells[shown.column + 1] ?? document.body);
                        if (at) void open(at, true);
                      }}
                    >
                      Edit
                    </button>
                  )}
                  {shown.value && <button onClick={() => void navigator.clipboard.writeText(shown.value!.text)}>Copy</button>}
                </>
              )}
            <button onClick={() => setShown(undefined)}>{shown.draft !== undefined ? "Cancel" : "Close"}</button>
          </div>
          {shown.error && <div className="db-error">{shown.error}</div>}
          {shown.draft !== undefined
            ? <textarea autoFocus spellCheck={false} value={shown.draft} onChange={(e) => setShown({ ...shown, draft: e.target.value })} />
            : !shown.error && <pre>{shown.value?.text ?? "Reading…"}</pre>}
        </div>
      )}
      <div className="db-bar db-foot">
        {bar}
        <span className="db-gap" />
        {total !== undefined && <span className="hint" title="Sum of the selected numbers">Sum <b>{total}</b></span>}
        <span className="hint">{copied || (picked.length > 0 && `${counted(picked, rows.columns.length)} selected`)}</span>
        {unfit && <span className="db-warn" title={NO_PAIRS}>Select two columns</span>}
        <span className="db-copy">
          <select
            aria-label="Format to copy rows in"
            value={format}
            onChange={(e) => (setFormat(e.target.value as Format), localStorage.setItem(FORMAT, e.target.value))}
          >
            {Object.entries(FORMATS).filter(([value]) => value !== "sql" || !toText).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <button disabled={!ids.length} title="Copy what is selected, or all rows that are shown" onClick={() => void copyCells()}>
            {picked.length ? "Copy Selected" : "Copy All"}
          </button>
        </span>
      </div>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
