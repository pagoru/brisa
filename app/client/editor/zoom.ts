/**
 * Zoom of the editor text: ⌘ + scroll, pinch, ⌘+ / ⌘- and ⌘0. It is a step up or down from the
 * `editor.fontSize` setting, so zooming never rewrites settings.json.
 */
import { isMod } from "../keys";
import { ViewPlugin, type EditorView } from "@codemirror/view";
import { useEffect, useState } from "react";

const KEY = "brisa.editorZoom";
const CHANGED = "brisa:zoom";

const clamp = (size: number) => Math.min(32, Math.max(8, size));
/** The size from the settings, and the pixels zoomed away from it. */
let base = 13;
let offset = Number(localStorage.getItem(KEY)) || 0;
let size = clamp(base + offset);

function apply() {
  document.documentElement.style.setProperty("--editor-font-size", `${Math.round(size)}px`);
  window.dispatchEvent(new Event(CHANGED));
}

export function setBaseFontSize(next: number) {
  base = next;
  size = clamp(base + offset);
  apply();
}

function zoomTo(next: number) {
  const before = Math.round(size);
  // Fractions are kept, so slow trackpad movements add up.
  size = clamp(next);
  if (Math.round(size) === before) return;
  offset = Math.round(size) - base;
  localStorage.setItem(KEY, String(offset));
  apply();
}

export const zoomIn = () => zoomTo(Math.round(size) + 1);
export const zoomOut = () => zoomTo(Math.round(size) - 1);
export const resetZoom = () => zoomTo(base);

/** Percent of the size in the settings. */
export function useZoom() {
  const percent = () => Math.round((Math.round(size) / base) * 100);
  const [value, setValue] = useState(percent);
  useEffect(() => {
    const update = () => setValue(percent());
    window.addEventListener(CHANGED, update);
    return () => window.removeEventListener(CHANGED, update);
  }, []);
  return value;
}

/** WebKit reports a trackpad pinch with these events; other engines send Ctrl + wheel. */
type Gesture = Event & { scale: number };

export const zoomGestures = ViewPlugin.define((view: EditorView) => {
  let start = size;
  const wheel = (e: WheelEvent) => {
    if (!isMod(e)) return;
    e.preventDefault();
    // Capped, so one notch of a mouse wheel is a small step.
    zoomTo(size * Math.exp(-Math.max(-20, Math.min(20, e.deltaY)) * 0.005));
  };
  const pinchStart = (e: Event) => {
    e.preventDefault();
    start = size;
  };
  const pinch = (e: Event) => {
    e.preventDefault();
    zoomTo(start * (e as Gesture).scale);
  };
  // The lines get a new height.
  const measure = () => view.requestMeasure();
  view.dom.addEventListener("wheel", wheel, { passive: false });
  view.dom.addEventListener("gesturestart", pinchStart);
  view.dom.addEventListener("gesturechange", pinch);
  window.addEventListener(CHANGED, measure);
  return {
    destroy() {
      view.dom.removeEventListener("wheel", wheel);
      view.dom.removeEventListener("gesturestart", pinchStart);
      view.dom.removeEventListener("gesturechange", pinch);
      window.removeEventListener(CHANGED, measure);
    },
  };
});
