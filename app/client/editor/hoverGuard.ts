import { closeHoverTooltips, hasHoverTooltips, type EditorView } from "@codemirror/view";

/**
 * Hover popups live in a shared layer outside their card, so nothing but the editor's own mouse tracking removes
 * them. A jump, a hidden window or a closed card leaves no mouse move to do it, and the popup stayed behind. Any of
 * these events closes every hover and drops whatever no editor owns anymore.
 */
const views = new Set<EditorView>();

export function dismissHovers() {
  for (const view of views) {
    // This runs on every key press and scroll: an update of every open file each time made keys show late.
    if (!hasHoverTooltips(view.state)) continue;
    try {
      view.dispatch({ effects: closeHoverTooltips });
    } catch {
      // A view being torn down has nothing to close.
    }
  }
  // Anything still drawn belongs to no live editor.
  // Looked up in the popups alone: a search of the whole window on every key adds up.
  document.querySelector(".editor-popups")?.querySelectorAll(".cm-tooltip-hover").forEach((el) => el.remove());
}

const modifiers = new Set(["Meta", "Control", "Alt", "Shift"]);
const onKey = (e: KeyboardEvent) => modifiers.has(e.key) || (isCopy(e) && textSelected()) || dismissHovers();
/** Scrolling or clicking inside a popup (its scrollbar, its text) must not close it. */
const inside = (e: Event) => e.target instanceof Element && !!e.target.closest(".cm-tooltip-hover");
const outside = (e: Event) => inside(e) || dismissHovers();
const onHide = () => document.hidden && dismissHovers();
const unlessHeld = () => cardHeld() || dismissHovers();

const openCard = () => document.querySelector(".editor-popups .cm-tooltip-hover");
/** By the physical key too, for layouts where C is not a Latin letter. */
const isCopy = (e: KeyboardEvent) => (e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === "c" || e.code === "KeyC" || e.key === "Insert");

/** Whether some text of a hover card is selected. */
function textSelected() {
  const selection = getSelection();
  if (!selection || selection.isCollapsed) return false;
  const node = selection.anchorNode;
  return !!(node instanceof Element ? node : node?.parentElement)?.closest(".cm-tooltip-hover");
}

/** The mouse button went down inside a card and is still down. */
let pressed = false;
function hold(on: boolean) {
  pressed = on;
  document.documentElement.classList.toggle("selecting-card", on);
}
/** A card in use stays open wherever the pointer goes: its text is being selected, or is selected to be copied. */
export const cardHeld = () => pressed || textSelected();

const onDown = (e: MouseEvent) => {
  hold(e.button === 0 && inside(e));
  outside(e);
};
const onUp = () => pressed && hold(false);

/** A little more than the padding of a card (theme.ts), so that a point this far in is over its content. */
const PADDING = 13;

/**
 * Selects up to the text nearest to a pointer dragged past the edge of the card, or onto its padding. WebKit goes back
 * to the start of the card there, so this comes after its own handling of the move, before the next paint.
 */
function selectWithin(card: Element, e: MouseEvent) {
  const box = card.getBoundingClientRect();
  const x = Math.min(Math.max(e.clientX, box.left + PADDING), box.right - PADDING);
  const y = Math.min(Math.max(e.clientY, box.top + PADDING), box.bottom - PADDING);
  if (x === e.clientX && y === e.clientY) return;
  requestAnimationFrame(() => {
    const at = document.caretRangeFromPoint(x, y);
    const selection = getSelection();
    if (at && selection?.anchorNode && card.contains(selection.anchorNode) && card.contains(at.startContainer)) selection.extend(at.startContainer, at.startOffset);
  });
}

/** How long the pointer may stay outside the code and the card while it goes from one to the other. */
const TRAVEL = 300;
/** Where the pointer was at the last move, and the timer of the move the editor has not seen yet. */
let last = { clientX: 0, clientY: 0 };
let waiting = 0;
let replaying = false;

function distanceTo(card: Element, e: { clientX: number; clientY: number }) {
  const box = card.getBoundingClientRect();
  return Math.hypot(Math.max(box.left - e.clientX, 0, e.clientX - box.right), Math.max(box.top - e.clientY, 0, e.clientY - box.bottom));
}

/**
 * CodeMirror closes the card on the first move that is neither over the code nor over the card. It does not get to see
 * the moves while the card is held, nor those that come closer to the card; the last of these reaches it a little later,
 * for a pointer that stopped on the way.
 */
function onMove(e: MouseEvent) {
  if (replaying) return;
  clearTimeout(waiting);
  const before = last;
  last = { clientX: e.clientX, clientY: e.clientY };
  const card = views.size ? openCard() : null;
  if (!card) return;
  if (pressed && !e.buttons) hold(false);
  if (pressed) selectWithin(card, e);
  const target = e.target;
  if (!(target instanceof Element) || !target.closest(".cm-editor")) return;
  if (cardHeld()) return e.stopPropagation();
  const distance = distanceTo(card, e);
  if (!distance || distance >= distanceTo(card, before)) return;
  e.stopPropagation();
  waiting = window.setTimeout(() => {
    replaying = true;
    target.dispatchEvent(new MouseEvent("mousemove", e));
    replaying = false;
  }, TRAVEL);
}

/** Leaving the editor or the card closes it too, unless it is held. */
const onLeave = (e: MouseEvent) => {
  if (!(e.target instanceof Element) || !e.target.matches(".cm-editor, .cm-tooltip-hover")) return;
  clearTimeout(waiting);
  if (cardHeld()) e.stopPropagation();
};

let listening = false;
function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener("blur", unlessHeld);
  document.addEventListener("visibilitychange", onHide);
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("mousedown", onDown, true);
  document.addEventListener("mouseup", onUp, true);
  document.addEventListener("mousemove", onMove, true);
  document.addEventListener("mouseleave", onLeave, true);
  document.addEventListener("scroll", outside, true);
  document.addEventListener("wheel", outside, { capture: true, passive: true });
  document.documentElement.addEventListener("mouseleave", unlessHeld);
}

/** Registers a view; the returned function drops it and clears what its popups left. */
export function guardHovers(view: EditorView) {
  views.add(view);
  listen();
  return () => {
    views.delete(view);
    dismissHovers();
  };
}
