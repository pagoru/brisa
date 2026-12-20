/** Rows of a table or a query, and a value on its own below them. */
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { ContextMenu, type MenuAt } from "../git/popups";
import { size } from "../http/body";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { dbCell, dbExport, type Cell, type Format, type Rows, type Whole } from "./api";
import { withBreaks, type Edit, type Edits } from "./edits";
import { cellText, failure, said, sorts } from "./format";
import { rowsTo } from "./selection";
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
  onOrder?: (column: string) => void;
  editing?: Editing;
  /** More for the bar below. */
  bar?: ReactNode;
};

const FORMATS: Record<Format, string> = { csv: "CSV", tsv: "TSV", json: "JSON", sql: "SQL inserts" };
const FORMAT = "brisa.database.format";

type LineProps = {
  cells: Cell[];
  row: number;
  at: number;
  columns: Rows["columns"];
  edits?: Edits[string];
  /** The column that is being typed in. */
  typing?: number;
  chosen: boolean;
  done: (value?: string) => void;
};

const Line = memo(({ cells, row, at, columns, edits, typing, chosen, done }: LineProps) => (
  <tr aria-selected={chosen} data-row={row}>
    <th>{at}</th>
    {cells.map((old, i) => {
      const edit = edits?.[columns[i].name];
      const cell = edit ? edit.value : old;
      const kind = cell === null ? "null" : typeof cell === "object" ? "part" : columns[i].number ? "number" : "";
      return (
        <td key={i} data-at={`${row} ${i}`} className={edit ? `${kind} edited` : kind} title={edit ? `Was ${cellText(old)}` : undefined}>
          {cellText(cell)}
          {typing === i && <Input value={typeof cell === "string" ? cell : ""} done={done} />}
        </td>
      );
    })}
  </tr>
));

function Input({ value, done }: { value: string; done: (value?: string) => void }) {
  const over = useRef(false);
  const end = (text?: string) => {
    if (over.current) return;
    over.current = true;
    // Untouched, a `NULL` is not an empty text.
    done(text === value ? undefined : text);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.nativeEvent.isComposing) end(e.currentTarget.value);
    else if (e.key === "Escape") end();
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

export function Grid({ id, name, rows, page = rows, first = 0, order = "", onOrder, editing, bar }: Props) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  /** Where a range starts. */
  const anchor = useRef<string>(undefined);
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
    setChosen(new Set());
  }, [page]);
  useEffect(() => setCopied(""), [page, chosen, format]);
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
    const shown = { title: `${at.head.name}, row ${first + at.row + 1}`, row: at.row, column: at.column, key: at.can ? at.key : undefined };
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
      setShown({ title: at.head.name, row: at.row, column: at.column, error: said(failure(e)) });
    }
  };
  const set = async (at: At, value: string | null) => {
    try {
      await hold(at);
      editing!.change(at.key!, at.head.name, at.old, { ...at.edit, value });
    } catch (e) {
      setShown({ title: at.head.name, row: at.row, column: at.column, error: said(failure(e)) });
    }
  };
  const done = useRef<(value?: string) => void>(() => {});
  done.current = (value) => {
    setInput(undefined);
    if (!input || value === undefined) return;
    const column = rows.columns[input.column].name;
    editing!.change(input.key, column, input.old, { ...editing!.edits[input.key]?.[column], value });
  };
  const finish = useRef((value?: string) => done.current(value)).current;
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

  const onMenu = (e: MouseEvent) => {
    const at = cellAt(e.target);
    if (!at) return;
    e.preventDefault();
    const mine = chosen.has(ids[at.row]) ? picked : [at.row];
    if (mine !== picked) setChosen(new Set([ids[at.row]]));
    const copy = async () => {
      const text = at.edit ? at.edit.value : typeof at.old === "string" ? at.old : at.old && (await ask(id, dbCell(id, name, at.row, at.column))).text;
      await navigator.clipboard.writeText(text ?? "NULL");
    };
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: mine.length > 1 ? `Copy ${mine.length} Rows as ${FORMATS[format]}` : `Copy Row as ${FORMATS[format]}`, run: () => void copyRows(mine) },
        { label: "Copy Value", run: () => void copy().catch((e) => setShown({ title: at.head.name, row: at.row, column: at.column, error: said(failure(e)) })) },
        ...(editing
          ? [
            "separator" as const,
            { label: "Edit", disabled: !at.can, hint: "Double click", run: () => void start(at) },
            { label: "Set to NULL", disabled: !at.can, run: () => void set(at, null) },
            { label: "Set to Empty Text", disabled: !at.can, run: () => void set(at, "") },
            { label: "Undo Change", disabled: !at.edit, run: () => editing.change(at.key!, at.head.name, at.old) },
          ]
          : []),
      ],
    });
  };
  const ids = useMemo(() => rows.rows.map((_, i) => rows.keys[i] ?? String(i)), [rows]);
  const picked = ids.flatMap((one, i) => (chosen.has(one) ? [i] : []));
  const copyRows = async (places = picked.length ? picked : ids.map((_, i) => i)) => {
    setCopied("Copying…");
    try {
      await writeText(await ask(id, dbExport(id, name, places, rows.keys.length ? places.map((i) => rows.keys[i]) : [], format)));
      setCopied(`${places.length} ${places.length === 1 ? "row" : "rows"} copied`);
    } catch (e) {
      setCopied("");
      setShown({ title: "Copy", row: 0, column: 0, error: said(failure(e)) });
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    const key = e.key.toLowerCase();
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
    if (mod && key === "a") setChosen(new Set(ids));
    // Text that is marked is what one means to copy.
    else if (mod && key === "c" && picked.length && !String(getSelection())) void copyRows();
    else if (key === "escape" && chosen.size) setChosen(new Set());
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  /** Chooses rows: one, or with Shift those up to it, or with Ctrl one more or less. By their numbers also by dragging. */
  const onMouseDown = (e: MouseEvent) => {
    const target = e.target as Element;
    if (e.button !== 0 || target.closest("input, thead")) return;
    const at = Number(target.closest<HTMLElement>("tr")?.dataset.row ?? NaN);
    const one = ids[at];
    if (one === undefined) return;
    const mod = e.ctrlKey || e.metaKey;
    const number = !!target.closest("th");
    // Else the browser marks the text in between.
    if (e.shiftKey || mod || number) {
      e.preventDefault();
      getSelection()?.removeAllRanges();
      (e.currentTarget as HTMLElement).focus({ preventScroll: true });
    }
    setChosen(rowsTo(ids, chosen, anchor.current, one, { range: e.shiftKey, add: mod }));
    if (!e.shiftKey) anchor.current = one;
    if (!number) return;
    const base = mod ? chosen : new Set<string>();
    const move = (to: globalThis.MouseEvent) => {
      const over = ids[Number((to.target as Element).closest?.<HTMLElement>("tr[data-row]")?.dataset.row ?? NaN)];
      if (over !== undefined && table.current?.contains(to.target as Node)) setChosen(rowsTo(ids, base, anchor.current, over, { range: true, add: mod }));
    };
    addEventListener("mousemove", move);
    addEventListener("mouseup", () => removeEventListener("mousemove", move), { once: true });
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
      <div className="db-scroll" tabIndex={0} onKeyDown={onKey} onMouseDown={onMouseDown} onClick={onClick} onDoubleClick={onDoubleClick} onContextMenu={onMenu}>
        <table ref={table} className={widths && "fixed"} style={widths && { width: widths.reduce((a, b) => a + b, 0) }}>
          {widths && <colgroup>{widths.map((width, i) => <col key={i} style={{ width }} />)}</colgroup>}
          <thead>
            <tr>
              <th title="Select all rows" onClick={() => setChosen(new Set(ids))} />
              {rows.columns.map((c, i) => {
                const down = sorted.get(c.name.toLowerCase());
                return (
                  <th key={i} title={c.name} aria-sort={!onOrder || down === undefined ? undefined : down ? "descending" : "ascending"}>
                    {onOrder ? <button onClick={() => onOrder(c.name)}>{c.name}</button> : c.name}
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
                chosen={chosen.has(ids[i])}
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
        <span className="hint">{copied || (picked.length > 0 && `${picked.length} selected`)}</span>
        <select
          aria-label="Format to copy rows in"
          value={format}
          onChange={(e) => (setFormat(e.target.value as Format), localStorage.setItem(FORMAT, e.target.value))}
        >
          {Object.entries(FORMATS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button disabled={!ids.length} title="Copy the selected rows, or all that are shown" onClick={() => void copyRows()}>
          {picked.length ? "Copy Selected" : "Copy All"}
        </button>
      </div>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
