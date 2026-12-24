/** What joins a side of the merge view to the result: colored bands, and the buttons of each change. */
import { useEffect, useReducer, useRef } from "react";
import type { EditorView } from "@codemirror/view";
import { icons } from "@brisa/parts/icons";
import type { Side } from "./merge3";
import { extent, type Views } from "./mergeScroll";
import { type Mark, marks, type Op, touches } from "./mergeState";

export const glyph = (d: string) => (
  <svg className="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
export const take = { left: glyph("M4 4l4 4-4 4M8.5 4l4 4-4 4"), right: glyph("M12 4L8 8l4 4M7.5 4l-4 4 4 4") };
/** The other side is already in: this one goes below it. */
const below = { left: glyph("M3.5 3.5l8 8M11.5 6v5.5H6"), right: glyph("M12.5 3.5l-8 8M4.5 6v5.5H10") };

type LinksProps = { views: Views; side: Side; run: (ops: Op[]) => void };

const LINK = 72;
const FLAT = 44;

/** The bands between a side and the result, with the buttons of each change at the side's end. */
export function Links({ views, side, run }: LinksProps) {
  const box = useRef<HTMLDivElement>(null);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(bump, []);
  const strip = box.current?.getBoundingClientRect();
  const list = views.center.state.field(marks);
  const place = (view: EditorView, m: Mark) => {
    const { top, bottom } = extent(view, m);
    const shift = view.documentTop - strip!.top;
    return { top: top + shift, bottom: bottom + shift };
  };
  const x = (n: number) => (side === "left" ? n : LINK - n);
  return (
    <div ref={box} className={`merge-links ${side}`}>
      {strip && (
        <svg width={LINK} height={strip.height}>
          {list.map((m, i) => {
            if (!touches(m.region, side)) return null;
            const a = place(views[side], views[side].state.field(marks)[i]);
            const b = place(views.center, m);
            if (Math.max(a.bottom, b.bottom) < 0 || Math.min(a.top, b.top) > strip.height) return null;
            const mid = (FLAT + LINK) / 2;
            const curve = (from: number, to: number) => `C${x(mid)} ${from} ${x(mid)} ${to}`;
            const upper = `M${x(0)} ${a.top}H${x(FLAT)}${curve(a.top, b.top)} ${x(LINK)} ${b.top}`;
            const lower = `M${x(0)} ${a.bottom}H${x(FLAT)}${curve(a.bottom, b.bottom)} ${x(LINK)} ${b.bottom}`;
            const fill = `${upper}V${b.bottom}C${x(mid)} ${b.bottom} ${x(mid)} ${a.bottom} ${x(FLAT)} ${a.bottom}H${x(0)}Z`;
            return (
              <g key={i} className={`merge-${m.region.tone}${m[side] !== "open" ? " merge-done" : ""}`}>
                <path className="band" d={fill} />
                <path className="edge" d={`${upper}${lower}`} />
              </g>
            );
          })}
        </svg>
      )}
      {strip && list.map((m, index) => {
        if (!touches(m.region, side) || m[side] !== "open") return null;
        const { top, bottom } = place(views[side], views[side].state.field(marks)[index]);
        // Stays in sight while any of the change is.
        const y = Math.max(Math.min(1, bottom - 20), top);
        if (y < -20 || y > strip.height) return null;
        const after = m[side === "left" ? "right" : "left"] === "applied";
        const apply = (
          <button key="apply" title={after ? "Add below the change already applied" : `Apply the ${side === "left" ? "local" : "incoming"} change`} onClick={() => run([{ index, side, action: "applied" }])}>
            {(after ? below : take)[side]}
          </button>
        );
        const ignore = <button key="ignore" title="Ignore this change" onClick={() => run([{ index, side, action: "ignored" }])}>{icons.close}</button>;
        return <div key={index} className="merge-actions" style={{ top: y }}>{side === "left" ? [ignore, apply] : [apply, ignore]}</div>;
      })}
    </div>
  );
}
