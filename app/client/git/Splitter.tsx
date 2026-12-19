import { useState } from "react";

/** A draggable width, saved per key; double-click resets it. */
export function useSplit(key: string, fallback: number, min: number, max: number) {
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(key));
    return saved ? Math.max(min, Math.min(max, saved)) : fallback;
  });
  const splitter = (
    <div
      className="git-splitter"
      role="separator"
      aria-orientation="vertical"
      title="Drag to resize, double-click to reset"
      onDoubleClick={() => {
        setWidth(fallback);
        localStorage.removeItem(key);
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        const startX = e.clientX;
        const start = width;
        let next = start;
        const target = e.currentTarget;
        target.setPointerCapture(e.pointerId);
        target.classList.add("dragging");
        const move = (ev: PointerEvent) => {
          next = Math.max(min, Math.min(max, start + ev.clientX - startX));
          setWidth(next);
        };
        const up = () => {
          target.classList.remove("dragging");
          target.removeEventListener("pointermove", move);
          target.removeEventListener("pointerup", up);
          target.removeEventListener("pointercancel", up);
          localStorage.setItem(key, String(next));
        };
        target.addEventListener("pointermove", move);
        target.addEventListener("pointerup", up);
        target.addEventListener("pointercancel", up);
      }}
    />
  );
  return { width, splitter };
}
