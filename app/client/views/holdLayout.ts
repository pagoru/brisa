/**
 * Keeps the page from being laid out while a view loads. Dockview measures after every step, and each measure
 * forces a layout of whatever changed: up to 160 per switch. The answers cannot change during a load, or are not
 * needed yet, so they are given from before it. Docs: docs/views-speed.md.
 */

import type { DockviewApi } from "dockview-react";

/** Replaces what a getter or method of `proto` answers, until the returned function is called. */
export function answer(proto: object, name: string, reply: (el: Element, read: () => unknown) => unknown) {
  const own = Object.getOwnPropertyDescriptor(proto, name);
  const read = own?.get ?? own?.value;
  if (!own || !read) return () => {};
  const asked = function (this: Element) {
    return reply(this, () => read.call(this));
  };
  Object.defineProperty(proto, name, own.get ? { ...own, get: asked } : { ...own, value: asked });
  return () => Object.defineProperty(proto, name, own);
}

/** The card area of this project: every open project has its own, and only one is shown. */
export const cardArea = (dock: DockviewApi) => dock.groups[0]?.element.closest<HTMLElement>(".dockview-theme-islands") ?? undefined;

/** Holds layout until the returned function is called, once the view has loaded. */
export function holdLayout(root?: HTMLElement) {
  const grid = root?.querySelector(".dv-dockview");
  if (!root || !grid) return () => {};
  // Dockview's own boxes, whose place a view does not change: from the grid up to the shell, and the floating layer.
  const boxes: Element[] = [...root.querySelectorAll(".dv-floating-overlay-host")];
  for (let el: Element | null = grid; el && root.contains(el); el = el.parentElement) boxes.push(el);
  const frame = new Map(boxes.map((el) => [el, el.getBoundingClientRect()]));
  const header = (selector: string, size: "offsetHeight" | "offsetWidth") => root.querySelector<HTMLElement>(selector)?.[size] ?? 0;
  const bar = {
    offsetHeight: header(".dv-tabs-and-actions-container:not(.dv-groupview-header-vertical)", "offsetHeight"),
    offsetWidth: header(".dv-groupview-header-vertical", "offsetWidth"),
  };
  // Dockview scrolls each tab it activates into view; that is done once at the end, by `showActiveTabs`.
  const isTab = (el: Element) => el.classList.contains("dv-tab") || el.classList.contains("dv-tabs-container");
  const undo = [
    ...(["offsetHeight", "offsetWidth"] as const).map((name) =>
      answer(HTMLElement.prototype, name, (el, read) =>
        el.classList.contains("dv-tabs-and-actions-container") ? bar[name] : isTab(el) ? 0 : read())),
    ...["offsetLeft", "offsetTop"].map((name) => answer(HTMLElement.prototype, name, (el, read) => (isTab(el) ? 0 : read()))),
    ...["clientWidth", "clientHeight", "scrollLeft", "scrollTop"].map((name) => answer(Element.prototype, name, (el, read) => (isTab(el) ? 0 : read()))),
    // Floating cards clamp themselves into the window after every add; the saved layout is already in bounds.
    answer(Element.prototype, "getBoundingClientRect", (el, read) =>
      frame.get(el) ?? (el.classList.contains("dv-resize-container") ? new DOMRect() : read())),
  ];
  return () => undo.forEach((restore) => restore());
}

/** Brings each card group's active tab into view, once the layout is final. Reads them all before it moves any. */
export function showActiveTabs(root?: HTMLElement) {
  const moves: [HTMLElement, number][] = [];
  root?.querySelectorAll<HTMLElement>(".dv-tab.dv-active-tab").forEach((tab) => {
    const bar = tab.parentElement;
    // A card in the stash has no tab bar in sight.
    if (!bar || tab.closest("[data-stash]")) return;
    if (tab.offsetLeft < bar.scrollLeft || tab.offsetLeft + tab.offsetWidth > bar.scrollLeft + bar.clientWidth) moves.push([bar, tab.offsetLeft]);
  });
  moves.forEach(([bar, left]) => (bar.scrollLeft = left));
}
