/**
 * Minimizing a card shrinks its group to the tab bar, and the neighbors take the space.
 * The state lives in the panels' params, so layouts and saved views keep it.
 */
import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { UI_FONT_SIZE } from "./settings/schema";
import { setting } from "./settings/store";
import { GAP } from "./views/layout";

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
 * A cell is sized with its share of the gaps, which the card does not show. So the bar's cell is the
 * bar plus that share: the card keeps its normal height and the neighbors take the rest.
 */
/** The height of the tab bar, as in app.css. */
const bar = () => (34 * setting("appearance.fontSize")) / UI_FONT_SIZE;

const barSize = (group: DockviewGroupPanel) => {
  const siblings = group.element.parentElement?.parentElement?.children.length ?? 1;
  return bar() + (GAP * (siblings - 1)) / siblings;
};

const fit = (group: DockviewGroupPanel) => {
  const size = barSize(group);
  // Setting constraints is itself a layout change, so only do it when they differ.
  if (group.element.dataset.barSize !== String(size)) {
    group.element.dataset.barSize = String(size);
    // New neighbors may now make room, so try again.
    delete group.element.dataset.fitHeight;
    group.api.setConstraints({ minimumHeight: size, maximumHeight: size });
  }
  if (Math.abs(group.height - bar()) <= 1) return;
  // Resizing fires a layout change, which fits again. When the last resize could not shrink the card
  // (alone in its column, or neighbors at their minimum), its height is the same and trying again
  // would loop forever in microtasks and freeze the window. app.css cuts such a card instead.
  if (group.element.dataset.fitHeight === String(group.height)) return;
  group.api.setSize({ height: size });
  group.element.dataset.fitHeight = String(group.height);
};

const wasMinimized = (group: DockviewGroupPanel) => group.panels.find((p) => (p.params as Params | undefined)?.minimized)?.params as Params | undefined;

/**
 * Opens a group that is not minimized and still has something of it: a card that joined, or left another group.
 * Only one that was shrunk to its tab bar gets another height, not one that is small on its own.
 */
const open = (group: DockviewGroupPanel) => {
  const stuck = group.element.hasAttribute("data-minimized") || group.height <= barSize(group) + 1;
  const height = wasMinimized(group)?.restore || 300;
  if (wasMinimized(group)) write(group, {});
  squeeze(group, false);
  if (stuck && group.height < MIN) group.api.setSize({ height });
};

/**
 * Layout changes can add or remove neighbors, so the cut cards follow. They can also add a card to a minimized
 * group, which opens it to show the card, or take one out to a group of its own, which is then minimized too.
 */
export const fitMinimized = (api: DockviewApi) =>
  api.groups.forEach((group) => {
    const cut = group.element.hasAttribute("data-minimized");
    if (isMinimized(group)) cut ? fit(group) : squeeze(group, true);
    else if (cut || wasMinimized(group)) open(group);
  });

const squeeze = (group: DockviewGroupPanel, on: boolean, smallest = MIN) => {
  // A card alone in its column cannot shrink, so the card itself is cut to the tab bar (see app.css).
  group.element.toggleAttribute("data-minimized", on);
  // Card content is drawn in a layer outside the card, sized to the card's real box, so hide it.
  group.panels.forEach((p) => {
    p.view.content.element.style.visibility = on ? "hidden" : "";
  });
  // Dockview ignores undefined, so restoring needs its own defaults.
  if (on) fit(group);
  else {
    delete group.element.dataset.barSize;
    delete group.element.dataset.fitHeight;
    group.api.setConstraints({ minimumHeight: smallest, maximumHeight: Number.MAX_SAFE_INTEGER });
  }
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
  }
}

/**
 * Frees a minimized card for a drag of its edge: it starts as tall as its tab bar. Returns what ends the drag:
 * a card left nearly closed is minimized again, with the height it had to restore.
 */
export function startRestore(group: DockviewGroupPanel) {
  const { restore } = read(group);
  const bar = barSize(group);
  write(group, {});
  squeeze(group, false, bar);
  return () => {
    const { height } = group;
    if (height < (bar + MIN) / 2) {
      write(group, { minimized: true, restore });
      squeeze(group, true);
      return;
    }
    squeeze(group, false);
    if (height < MIN) group.api.setSize({ height: MIN });
  };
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
    if (isMinimized(group)) squeeze(group, true);
    // Also one saved while it was stuck at the height of a tab bar.
    else open(group);
  });
}
