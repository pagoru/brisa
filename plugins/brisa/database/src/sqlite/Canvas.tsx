/** The tables on a plane, with a line for each relation. Everything is changed where it is drawn. */
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { box, defaultText, keyField, links, parseField, typeText, type Field, type Link, type Model, type Table } from "./model";

export type Selected = { table: string; field?: string };
type Look = { x: number; y: number; zoom: number };
export type CanvasApi = { /** Shows all, or a table with what it is related to. */ fit: (around?: string) => void; zoom: (by: number) => void; middle: () => { x: number; y: number }; show: (table: string) => void };
type Props = {
  api: Ref<CanvasApi>;
  model: Model;
  /** The tables as they are applied, to mark what is new. */
  base: Model;
  /** Absent without a database. */
  counts?: Record<string, number | null>;
  /** How many rows of a table belong to the chosen one, by table id. */
  linked: Record<string, number>;
  selected?: Selected;
  /** The table whose name is being typed. */
  naming?: string;
  /** `held` while the pointer is down: it may still be dragged, so nothing should move. */
  onSelect: (s?: Selected, held?: boolean) => void;
  onMove: (table: string, x: number, y: number, done: boolean) => void;
  onRename: (table: string, name: string) => void;
  onNaming: (table?: string) => void;
  onField: (table: string, field: Field) => void;
  /** A dot was dragged from a field, or from the table itself, onto a table or an empty place. */
  onLink: (from: Selected, to: string | { x: number; y: number }) => void;
  onCreate: (x: number, y: number) => void;
  onRows: (table: string) => void;
  /** A table was let go over the query, or over the button that opens it. */
  onCode: (table: string, x: number, y: number) => void;
  /** The tables of the last query, by name. */
  used: Record<string, "read" | "changed">;
};

const { WIDTH, HEAD, ROW } = box;
const icon = (d: string) => <svg className="kd-icon" viewBox="0 0 12 12" aria-hidden><path d={d} fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const KEY = icon("M7.2 4.8 1.5 10.5M3 9l1.5 1.5M9.8 2.2a2.1 2.1 0 1 0-3 3 2.1 2.1 0 0 0 3-3z");
const ONCE = icon("M2.5 3.5h7M2.5 6h7M2.5 8.5h4");
const LINK = icon("M2 6h8M7 3l3 3-3 3");

/** Where a field's line starts, on the side that is nearer to the other table. */
const rowY = (t: Table, f?: Field) => t.y + (f ? HEAD + (t.fields.indexOf(f) + 0.5) * ROW : HEAD / 2);

function ends({ from, field, to }: Link) {
  const y1 = rowY(from, field), y2 = rowY(to, keyField(to));
  if (from === to) return { x1: from.x + WIDTH, y1, x2: to.x + WIDTH, y2, s1: 1, s2: 1 };
  const gap = 24;
  if (from.x >= to.x + WIDTH + gap) return { x1: from.x, y1, x2: to.x + WIDTH, y2, s1: -1, s2: 1 };
  if (to.x >= from.x + WIDTH + gap) return { x1: from.x + WIDTH, y1, x2: to.x, y2, s1: 1, s2: -1 };
  // One above the other: around the side.
  const right = Math.max(from.x, to.x) + WIDTH;
  return { x1: from.x + WIDTH, y1, x2: to.x + WIDTH, y2, s1: 1, s2: 1, out: right };
}

const curve = (x1: number, y1: number, s1: number, x2: number, y2: number, s2: number) => {
  const pull = s1 === s2 ? 46 + Math.abs(x1 - x2) / 2 : Math.max(36, Math.abs(x2 - x1) / 2);
  return `M${x1} ${y1}C${x1 + s1 * pull} ${y1} ${x2 + s2 * pull} ${y2} ${x2} ${y2}`;
};

/** A foot where many rows can be, a bar where there is one, a ring where there may be none. */
function Line({ link, state, label, onClick }: { link: Link; state: string; label?: ReactNode; onClick: () => void }) {
  const { x1, y1, x2, y2, s1, s2 } = ends(link);
  const one = link.field.index === "unique" || (link.field.key && link.from.fields.filter((f) => f.key).length === 1);
  const a = x1 + s1 * 12, b = x2 + s2 * 12;
  return (
    <g className={`kd-line ${state}`} onClick={(e) => (e.stopPropagation(), onClick())}>
      <title>{`${link.from.name}.${link.field.name} refers to ${link.to.name}${link.field.optional ? ", or to nothing" : ""}`}</title>
      <path className="hit" d={curve(x1, y1, s1, x2, y2, s2)} />
      <path d={`M${x1} ${y1}H${a}${curve(a, y1, s1, b, y2, s2)}M${b} ${y2}H${x2}`} />
      <path d={one ? `M${x1 + s1 * 7} ${y1 - 5}v10` : `M${x1} ${y1 - 6}L${a} ${y1}L${x1} ${y1 + 6}`} />
      {link.field.optional ? <circle cx={x2 + s2 * 7} cy={y2} r={4} /> : <path d={`M${x2 + s2 * 7} ${y2 - 5}v10`} />}
      {label && <foreignObject x={(x1 + x2) / 2 - 40} y={(y1 + y2) / 2 - 11} width={80} height={22}>{label}</foreignObject>}
    </g>
  );
}

function FieldInput({ onDone, model }: { onDone: (f?: Field) => void; model: Model }) {
  const [text, setText] = useState("");
  const made = parseField(text, model);
  const bad = !!text.trim() && !made;
  return (
    <div className={bad ? "kd-add bad" : "kd-add"}>
      <input
        autoFocus
        spellCheck={false}
        aria-label="New column"
        placeholder="name type"
        title="As: price real, status new|paid, user_id, stock integer = 0, note?"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => onDone(made)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") setText(""), onDone();
          // Another one can follow.
          if (e.key === "Enter" && made) onDone({ ...made }), setText("");
          else if (e.key === "Enter" && !text) onDone();
        }}
      />
      {text && !text.includes("=") && <span className="hint">{made ? typeText(model, made) + (made.optional ? "?" : "") : "no such type"}</span>}
    </div>
  );
}

export function Canvas(p: Props) {
  const { model, base, selected } = p;
  const place = useRef<HTMLDivElement>(null);
  const [look, setLook] = useState<Look>({ x: 40, y: 40, zoom: 1 });
  const now = useRef({ look, model, p });
  now.current = { look, model, p };
  /** A line that is being drawn. */
  const [drawn, setDrawn] = useState<{ from: Selected; x: number; y: number; over?: string }>();
  const [adding, setAdding] = useState<string>();
  const [moving, setMoving] = useState<string>();
  /** A table on its way to the query. */
  const [taken, setTaken] = useState<{ name: string; x: number; y: number }>();

  const at = (e: { clientX: number; clientY: number }) => {
    const r = place.current!.getBoundingClientRect(), { x, y, zoom } = now.current.look;
    return { x: (e.clientX - r.left - x) / zoom, y: (e.clientY - r.top - y) / zoom };
  };
  const zoomAt = (to: number, cx: number, cy: number) => setLook((l) => {
    const zoom = Math.min(1.6, Math.max(0.3, to));
    return { zoom, x: cx - ((cx - l.x) * zoom) / l.zoom, y: cy - ((cy - l.y) * zoom) / l.zoom };
  });
  const fit = (around?: string) => {
    const { clientWidth: w, clientHeight: h } = place.current!, { model } = now.current;
    // Hidden.
    if (!w) return;
    const all = around ? model.filter((t) => t.id === around || links(model).some((l) => (l.from.id === around && l.to === t) || (l.to.id === around && l.from === t))) : model;
    if (!all.length) return setLook({ x: 40, y: 40, zoom: 1 });
    const x1 = Math.min(...all.map((t) => t.x)), y1 = Math.min(...all.map((t) => t.y));
    const x2 = Math.max(...all.map((t) => t.x + WIDTH)), y2 = Math.max(...all.map((t) => t.y + box.height(t)));
    const zoom = Math.min(1, Math.max(0.3, Math.min((w - 64) / (x2 - x1), (h - 76) / (y2 - y1))));
    setLook({ zoom, x: (w - (x1 + x2) * zoom) / 2, y: (h - 20 - (y1 + y2) * zoom) / 2 });
  };
  useImperativeHandle(p.api, () => ({
    fit,
    zoom: (by) => zoomAt(now.current.look.zoom * by, place.current!.clientWidth / 2, place.current!.clientHeight / 2),
    middle: () => { const r = place.current!.getBoundingClientRect(); return at({ clientX: r.left + r.width / 2 - WIDTH / 2, clientY: r.top + r.height / 3 }); },
    show: (id) => {
      const t = now.current.model.find((t) => t.id === id), { clientWidth: w, clientHeight: h } = place.current!;
      if (!t) return;
      setLook((l) => {
        const left = t.x * l.zoom + l.x, top = t.y * l.zoom + l.y, right = left + WIDTH * l.zoom, bottom = top + Math.min(h - 40, box.height(t) * l.zoom);
        return { ...l, x: l.x + (left < 20 ? 20 - left : right > w - 20 ? w - 20 - right : 0), y: l.y + (top < 20 ? 20 - top : bottom > h - 30 ? h - 30 - bottom : 0) };
      });
    },
  }));
  // Shows all of it, and again when the card changes its size until someone moves it.
  const own = useRef(false);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(() => own.current || fit());
    watch.observe(place.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    const element = place.current!;
    // Not React's, which cannot stop the page from zooming.
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      own.current = true;
      const r = element.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(now.current.look.zoom * Math.exp(-e.deltaY / 300), e.clientX - r.left, e.clientY - r.top);
      else setLook((l) => ({ ...l, x: l.x - (e.shiftKey ? e.deltaY : e.deltaX), y: l.y - (e.shiftKey ? 0 : e.deltaY) }));
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  /** Follows the mouse until it is let go. */
  const follow = (e: PointerEvent, move: (e: globalThis.PointerEvent, dx: number, dy: number) => void, end?: (e: globalThis.PointerEvent, moved: boolean) => void) => {
    const { clientX, clientY } = e;
    let moved = false;
    const onMove = (to: globalThis.PointerEvent) => {
      moved ||= Math.hypot(to.clientX - clientX, to.clientY - clientY) > 3;
      if (moved) move(to, to.clientX - clientX, to.clientY - clientY);
    };
    const onEnd = (to: globalThis.PointerEvent) => {
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onEnd);
      end?.(to, moved);
    };
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onEnd);
  };
  const pan = (e: PointerEvent) => {
    // From now on it stays as it is, also when the panel beside it opens.
    own.current = true;
    if ((e.button !== 0 && e.button !== 1) || (e.target as Element).closest(".kd-table, .kd-line")) return;
    const start = now.current.look;
    follow(e, (_, dx, dy) => { own.current = true; setLook((l) => ({ ...l, x: start.x + dx, y: start.y + dy })); }, (_, moved) => moved || p.onSelect());
  };
  const drag = (e: PointerEvent, t: Table) => {
    if (e.button !== 0 || (e.target as Element).closest("input, button, .kd-dot")) return;
    const { zoom } = now.current.look;
    let to = { x: t.x, y: t.y };
    let code = false;
    p.onSelect({ table: t.id }, true);
    follow(e, (now_, dx, dy) => {
      code = !!document.elementFromPoint(now_.clientX, now_.clientY)?.closest("[data-code]");
      for (const el of document.querySelectorAll("[data-code]")) el.classList.toggle("over", code);
      setTaken(code ? { name: t.name, x: now_.clientX, y: now_.clientY } : undefined);
      if (code) return setMoving(undefined), now.current.p.onMove(t.id, t.x, t.y, false);
      setMoving(t.id);
      to = { x: Math.round((t.x + dx / zoom) / 10) * 10, y: Math.round((t.y + dy / zoom) / 10) * 10 };
      own.current = true;
      now.current.p.onMove(t.id, to.x, to.y, false);
    }, (end, moved) => {
      setMoving(undefined);
      setTaken(undefined);
      for (const el of document.querySelectorAll("[data-code]")) el.classList.remove("over");
      if (code) now.current.p.onCode(t.id, end.clientX, end.clientY);
      else if (moved) now.current.p.onMove(t.id, to.x, to.y, true);
      else now.current.p.onSelect({ table: t.id });
    });
  };
  const overAt = (e: globalThis.PointerEvent) => document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(".kd-table")?.dataset.id;
  const draw = (e: PointerEvent, from: Selected) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    follow(e, (to) => setDrawn({ from, ...at(to), over: overAt(to) }), (to, moved) => {
      setDrawn(undefined);
      if (moved) now.current.p.onLink(from, overAt(to) ?? at(to));
    });
  };

  const all = links(model);
  const line = drawn && model.find((t) => t.id === drawn.from.table);
  const near = (id: string) => selected && all.some((l) => (l.from.id === id && l.to.id === selected.table) || (l.to.id === id && l.from.id === selected.table));
  const anyLinked = Object.keys(p.linked).length > 0;
  return (
    <div
      ref={place}
      className={drawn ? "kd-canvas drawing" : "kd-canvas"}
      style={{ backgroundPosition: `${look.x}px ${look.y}px`, backgroundSize: `${20 * look.zoom}px ${20 * look.zoom}px` }}
      onPointerDown={pan}
      onDoubleClick={(e) => { if ((e.target as Element).closest(".kd-table, .kd-line")) return; const { x, y } = at(e); p.onCreate(Math.round((x - 30) / 10) * 10, Math.round((y - 16) / 10) * 10); }}
    >
      <div className="kd-plane" style={{ transform: `translate(${look.x}px, ${look.y}px) scale(${look.zoom})` }}>
        <svg className="kd-lines">
          {all.map((l) => {
            const old = base.find((t) => t.id === l.from.id)?.fields.find((f) => f.id === l.field.id);
            const on = selected && (selected.field ? selected.field === l.field.id : selected.table === l.from.id || selected.table === l.to.id);
            const other = selected?.table === l.from.id ? l.to.id : l.from.id, count = on && !selected.field ? p.linked[other] : undefined;
            return <Line key={l.field.id} link={l} state={`${on ? "on" : ""} ${old?.ref === l.field.ref ? "" : "new"}`} onClick={() => p.onSelect({ table: l.from.id, field: l.field.id })} label={count !== undefined && <span className="kd-count">{count} {count === 1 ? "row" : "rows"}</span>} />;
          })}
          {line && drawn && (() => {
            const f = line.fields.find((f) => f.id === drawn.from.field), right = drawn.x > line.x + WIDTH / 2, x = right ? line.x + WIDTH : line.x;
            return <g className="kd-line drawn"><path d={curve(x, rowY(line, f), right ? 1 : -1, drawn.x, drawn.y, right ? -1 : 1)} /></g>;
          })()}
        </svg>
        {model.map((t) => {
          const old = base.find((b) => b.id === t.id);
          const names = ["kd-table", !old && "new", selected?.table === t.id && "on", near(t.id) && "near", drawn?.over === t.id && "over", moving === t.id && "moving", anyLinked && selected?.table !== t.id && p.linked[t.id] === undefined && "far", p.used[t.name]].filter(Boolean).join(" ");
          return (
            <div key={t.id} data-id={t.id} data-name={t.name} className={names} style={{ left: t.x, top: t.y, width: WIDTH }}>
              <div className="kd-head" onPointerDown={(e) => drag(e, t)} onDoubleClick={() => p.onNaming(t.id)}>
                {p.naming === t.id
                  ? (
                    <input
                      autoFocus
                      spellCheck={false}
                      aria-label="Table name"
                      defaultValue={t.name}
                      onFocus={(e) => e.currentTarget.select()}
                      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") { e.currentTarget.blur(); if (!old) setAdding(t.id); } else if (e.key === "Escape") { e.currentTarget.value = t.name; e.currentTarget.blur(); } }}
                      onBlur={(e) => { p.onNaming(); const name = e.currentTarget.value.trim().replace(/\W+/g, "_"); if (name && name !== t.name) p.onRename(t.id, name); }}
                    />
                  )
                  : <b title="Double click to rename">{t.name}</b>}
                {p.used[t.name] && <span className="kd-used">{p.used[t.name]}</span>}
                {old && p.counts && <button className="kd-rows" title="Show the rows" onClick={() => p.onRows(t.id)}>{p.counts[old.name] === null ? "rows" : `${p.counts[old.name] ?? 0} ${p.counts[old.name] === 1 ? "row" : "rows"}`}</button>}
                <span className="kd-dot" title="Drag to another table to relate them" onPointerDown={(e) => draw(e, { table: t.id })} />
              </div>
              {t.fields.map((f) => {
                const was = old?.fields.find((x) => x.id === f.id);
                const state = !old ? "" : !was ? "added" : JSON.stringify(was) !== JSON.stringify(f) ? "edited" : "";
                return (
                  <div key={f.id} data-field={f.name} className={`kd-field ${state} ${selected?.field === f.id ? "on" : ""}`} onClick={() => p.onSelect({ table: t.id, field: f.id })}>
                    <span className="kd-mark">{f.key ? KEY : f.kind === "ref" ? LINK : f.index ? ONCE : null}</span>
                    <span className="kd-name">{f.name}</span>
                    <span className="kd-type" title={[typeText(model, f), f.index === "unique" && "only once", f.default !== undefined && `${defaultText(f)} by default`, f.check].filter(Boolean).join(", ")}>{typeText(model, f)}{f.optional && "?"}</span>
                    <span className="kd-dot" title={f.kind === "ref" ? "Drag to another table to refer to that one" : "Drag to another table to make this a reference"} onPointerDown={(e) => draw(e, { table: t.id, field: f.id })} />
                  </div>
                );
              })}
              {adding === t.id
                ? <FieldInput model={model} onDone={(f) => { if (f) p.onField(t.id, f); else setAdding(undefined); if (document.activeElement?.closest(".kd-add") === null) setAdding(undefined); }} />
                : <button className="kd-more" onClick={() => setAdding(t.id)}>+ Column</button>}
            </div>
          );
        })}
      </div>
      {taken && createPortal(<div className="kd-taken" style={{ left: taken.x + 12, top: taken.y + 8 }}>{taken.name}</div>, document.body)}
    </div>
  );
}
