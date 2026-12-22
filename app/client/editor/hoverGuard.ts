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
const onKey = (e: KeyboardEvent) => modifiers.has(e.key) || dismissHovers();
/** Scrolling or clicking inside a popup (its scrollbar, its text) must not close it. */
const inside = (e: Event) => e.target instanceof Element && !!e.target.closest(".cm-tooltip-hover");
const outside = (e: Event) => inside(e) || dismissHovers();
const onHide = () => document.hidden && dismissHovers();

let listening = false;
function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener("blur", dismissHovers);
  document.addEventListener("visibilitychange", onHide);
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("mousedown", outside, true);
  document.addEventListener("scroll", outside, true);
  document.addEventListener("wheel", outside, { capture: true, passive: true });
  document.documentElement.addEventListener("mouseleave", dismissHovers);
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
