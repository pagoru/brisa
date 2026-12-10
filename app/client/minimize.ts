/**
 * Minimizing a card shrinks its group to the tab bar, and the neighbors take the space.
 * The state lives in the panels' params, so layouts and saved views keep it.
 */
import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { GAP } from "./views/layout";

/** The tab bar (--dv-tabs-and-actions-container-height) plus the gap, which a card's size includes. */
const BAR = 34 + GAP;
/** Dockview's smallest card height. */
const MIN = 100;

type Params = { minimized?: boolean; restore?: number };

/** A group is minimized only when all its cards are: one that joined from elsewhere must not shrink it. */
const read = (group: DockviewGroupPanel): Params => {
  const all = group.panels.map((p) => p.params as Params | undefined);
  return all.length && all.every((p) => p?.minimized) ? all[0]! : {};
};

const write = (group: DockviewGroupPanel, params: Params) =>
  group.panels.forEach((p) => p.api.updateParameters({ minimized: params.minimized, restore: params.restore }));

/**
 * A card's cell also holds its share of the gaps, which the card shows as space around it. The cut card
 * must fill that share too, or its bottom edge stops short of the cards beside it.
 */
const fit = (group: DockviewGroupPanel) => {
  const siblings = group.element.parentElement?.parentElement?.children.length ?? 1;
  const share = (GAP * (siblings - 1)) / siblings;
  const bar = BAR - GAP + share;
  group.element.style.setProperty("--card-bar", `${bar}px`);
  // A cell left taller than the bar would keep space the neighbors should take.
  const cell = group.element.parentElement?.getBoundingClientRect().height ?? bar;
  if (siblings > 1 && cell > bar + 1) group.api.setSize({ height: BAR });
};

/** Layout changes can add or remove neighbors, so the cut cards follow. */
export const fitMinimized = (api: DockviewApi) => api.groups.filter(isMinimized).forEach(fit);

const squeeze = (group: DockviewGroupPanel, on: boolean) => {
  // A card alone in its column cannot shrink, so the card itself is cut to the tab bar (see app.css).
  group.element.toggleAttribute("data-minimized", on);
  if (on) fit(group);
  // Card content is drawn in a layer outside the card, sized to the card's real box, so hide it.
  group.panels.forEach((p) => {
    p.view.content.element.style.visibility = on ? "hidden" : "";
  });
  group.api.setConstraints(
    // Dockview ignores undefined, so restoring needs its own defaults.
    on ? { minimumHeight: BAR, maximumHeight: BAR } : { minimumHeight: MIN, maximumHeight: Number.MAX_SAFE_INTEGER },
  );
};

export const isMinimized = (group?: DockviewGroupPanel) => !!group && !!read(group).minimized;

export function toggleMinimize(group?: DockviewGroupPanel) {
  if (!group) return;
  // A maximized card hides the others, so minimizing it would leave an empty window.
  if (group.api.isMaximized()) group.api.exitMaximized();
  const { minimized, restore } = read(group);
  if (minimized) {
    squeeze(group, false);
    group.api.setSize({ height: restore || 300 });
    write(group, {});
  } else {
    write(group, { minimized: true, restore: group.height });
    squeeze(group, true);
    group.api.setSize({ height: BAR });
  }
}

/** Maximizes the card, or brings the others back when one already is. */
export function toggleMaximize(api: DockviewApi, group?: DockviewGroupPanel) {
  if (api.hasMaximizedGroup()) return api.exitMaximizedGroup();
  if (!group) return;
  // A minimized card would be maximized to just its tab bar.
  if (isMinimized(group)) toggleMinimize(group);
  group.api.maximize();
}

/** Constraints are not saved with a layout, so put them back after one loads. */
export function applyMinimized(api: DockviewApi) {
  api.groups.forEach((group) => {
    if (!isMinimized(group)) {
      // Cards that were minimized in another group keep nothing of it here.
      if (group.panels.some((p) => (p.params as Params | undefined)?.minimized)) write(group, {});
      squeeze(group, false);
      return;
    }
    squeeze(group, true);
    group.api.setSize({ height: BAR });
  });
}
