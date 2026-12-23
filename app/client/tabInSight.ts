/** Keeps the open tab of every card whole and in its bar. Docs: docs/card-tabs.md. */

import type { DockviewApi } from "dockview-react";
import { loading } from "./project";

type Span = { left: number; right: number };

/** How far the bar must scroll to show the whole tab. A tab wider than its bar shows its start. */
export function scrollToShow(bar: Span, tab: Span) {
  if (tab.right > bar.right) return Math.min(tab.right - bar.right, tab.left - bar.left);
  return Math.min(tab.left - bar.left, 0);
}

export function keepTabInSight(api: DockviewApi) {
  const bars = () => api.groups.flatMap((group) => group.element.querySelector<HTMLElement>(".dv-tabs-container") ?? []);
  const show = () => {
    // A view being loaded shows its tabs at the end (views/holdLayout.ts).
    if (loading.on) return;
    const moves = bars().map((bar) => {
      const tab = bar.querySelector(".dv-active-tab");
      return [bar, tab ? scrollToShow(bar.getBoundingClientRect(), tab.getBoundingClientRect()) : 0] as const;
    });
    for (const [bar, by] of moves) {
      if (Math.abs(by) < 1) continue;
      bar.scrollLeft += by;
      // Dockview puts back the place it knows on its next frame. The browser would tell it of this one only later.
      bar.dispatchEvent(new Event("scroll"));
    }
  };
  let frame = 0;
  const soon = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(show);
  };
  // A new tab is empty until its title is drawn, and the bar shrinks when the menu of hidden tabs appears beside it.
  const sizes = new ResizeObserver(soon);
  const watched = new Set<Element>();
  const update = () => {
    if (loading.on) return;
    const now = new Set<Element>(bars().flatMap((bar) => [bar, ...bar.querySelectorAll(".dv-tab")]));
    for (const el of watched) if (!now.has(el)) { sizes.unobserve(el); watched.delete(el); }
    for (const el of now) if (!watched.has(el)) { sizes.observe(el); watched.add(el); }
    soon();
  };
  api.onDidLayoutChange(update);
  api.onDidActivePanelChange(update);
}
