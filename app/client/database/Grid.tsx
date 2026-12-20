/** Rows of a table or a query, and a value on its own below them. */
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { ContextMenu, type MenuAt } from "../git/popups";
import { size } from "../http/body";
import { dbCell, type Cell, type Rows, type Whole } from "./api";
import { withBreaks, type Edit, type Edits } from "./edits";
import { cellText, failure, said, sorts } from "./format";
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
};

type LineProps = {
  cells: Cell[];
  row: number;
  at: number;
  columns: Rows["columns"];
  edits?: Edits[string];
  /** The column that is being typed in. */
  typing?: number;
  done: (value?: string) => void;
};

const Line = memo(({ cells, row, at, columns, edits, typing, done }: LineProps) => (
  <tr>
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

export function Grid({ id, name, rows, page = rows, first = 0, order = "", onOrder, editing }: Props) {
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
  }, [page]);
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
    const copy = async () => {
      const text = at.edit ? at.edit.value : typeof at.old === "string" ? at.old : at.old && (await ask(id, dbCell(id, name, at.row, at.column))).text;
      await navigator.clipboard.writeText(text ?? "NULL");
    };
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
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
  const onClick = (e: MouseEvent) => {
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
      <div className="db-scroll" onClick={onClick} onDoubleClick={onDoubleClick} onContextMenu={onMenu}>
        <table ref={table} className={widths && "fixed"} style={widths && { width: widths.reduce((a, b) => a + b, 0) }}>
          {widths && <colgroup>{widths.map((width, i) => <col key={i} style={{ width }} />)}</colgroup>}
          <thead>
            <tr>
              <th />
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
                key={rows.keys[i] ?? i}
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
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
