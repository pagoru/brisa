/**
 * The edges between cards. Dragging the top one of a minimized card opens it, at the height the pointer leaves it.
 * The cursor of a drag stays the same wherever the pointer goes.
 */
import type { DockviewApi } from "dockview-react";
import { isMinimized, startRestore } from "./minimize";

/** How far up the pointer goes before it is a drag and not a click. */
const DISTANCE = 6;

const ENDS = ["pointerup", "pointercancel", "contextmenu"];

/** The edge between two cards, when the pointer is on one. */
const edgeOf = (target: EventTarget | null) => (target as Element | null)?.closest?.<HTMLElement>(".dv-sash") ?? undefined;

/** Whether an edge is between two stacked cards, and so moves up and down. */
const isStacked = (edge: HTMLElement) => !!edge.closest(".dv-split-view-container")?.classList.contains("dv-vertical");

/** Keeps the cursor of a drag until it ends (app.css): the edge is thin, and the pointer leaves it. */
function holdCursor(edge: HTMLElement) {
  const root = document.documentElement;
  root.dataset.resizing = isStacked(edge) ? "ns" : "ew";
  const end = () => {
    delete root.dataset.resizing;
    for (const type of ENDS) document.removeEventListener(type, end, true);
  };
  for (const type of ENDS) document.addEventListener(type, end, true);
}

/** The minimized cards right below an edge: one, or those of a row. */
function cardsBelow(api: DockviewApi, edge: HTMLElement) {
  if (!isStacked(edge)) return [];
  const split = edge.closest(".dv-split-view-container")!;
  // Dockview keeps one edge per pair of neighbors, in the same order.
  const at = [...edge.parentElement!.children].indexOf(edge);
  const below = split.querySelector(":scope > .dv-view-container")?.children[at + 1];
  if (!below) return [];
  return api.groups.filter((group) => {
    if (!below.contains(group.element) || !isMinimized(group)) return false;
    let view = group.element.closest(".dv-view");
    while (view && view !== below) {
      const parent = view.closest(".dv-split-view-container");
      // A card in a column of its own has another edge.
      if (!parent || parent.classList.contains("dv-vertical")) return false;
      view = parent.closest(".dv-view");
    }
    return view === below;
  });
}

/** Dockview gives an edge no cursor when the card below has a fixed height, as a minimized one has. */
export function edgeHover(api: DockviewApi, target: EventTarget | null) {
  const edge = edgeOf(target);
  if (edge) edge.style.cursor = cardsBelow(api, edge).length ? "ns-resize" : "";
}

/**
 * Keeps the browser out of a press on an edge. It would start selecting text, and what it selected stays. A later drag
 * of an edge is then taken for a drag of that text, so the edge gets no moves, and WebKit forgets to tell the next press.
 */
export function edgeGrab(press: { target: EventTarget | null; preventDefault: () => void }) {
  if (edgeOf(press.target)) press.preventDefault();
}

type Press = { target: EventTarget | null; button: number; clientX: number; clientY: number; pointerId: number; stopPropagation: () => void };

/** Runs before dockview sees the press, which reads the limits of the cards there and would not move the edge. */
export function edgePress(api: DockviewApi, press: Press, done: () => void) {
  const edge = press.button === 0 ? edgeOf(press.target) : undefined;
  const cards = edge ? cardsBelow(api, edge) : [];
  // An edge that cannot move has no cursor either.
  if (!edge || (!cards.length && edge.classList.contains("dv-disabled"))) return;
  holdCursor(edge);
  if (!cards.length) return;
  press.stopPropagation();
  const { clientX, clientY, pointerId } = press;

  const stop = () => {
    document.removeEventListener("pointermove", move, true);
    for (const type of ENDS) document.removeEventListener(type, stop, true);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointerId || clientY - e.clientY < DISTANCE) return;
    stop();
    const ends = cards.map(startRestore);
    // From here it is a normal drag, so the neighbors move as in any other. It started where the pointer went down.
    edge.dispatchEvent(new PointerEvent("pointerdown", { clientX, clientY, pointerId, button: 0, bubbles: true }));
    const end = () => {
      for (const type of ENDS) document.removeEventListener(type, end);
      ends.forEach((it) => it());
      done();
    };
    // After dockview's own, which are on the document too.
    for (const type of ENDS) document.addEventListener(type, end);
  };
  document.addEventListener("pointermove", move, true);
  for (const type of ENDS) document.addEventListener(type, stop, true);
}
