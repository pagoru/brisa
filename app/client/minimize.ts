/**
 * Minimizing a card shrinks its group to the tab bar, and the neighbors take the space.
 * The state lives in the panels' params, so layouts and saved views keep it.
 */
import type { DockviewApi, DockviewGroupPanel } from "dockview-react";

/** Matches --dv-tabs-and-actions-container-height. */
const BAR = 34;

type Params = { minimized?: boolean; restore?: number };

const read = (group: DockviewGroupPanel): Params => {
  const found = group.panels.map((p) => p.params as Params | undefined).find((p) => p?.minimized);
  return found ?? {};
};

const write = (group: DockviewGroupPanel, params: Params) =>
  group.panels.forEach((p) => p.api.updateParameters({ minimized: params.minimized, restore: params.restore }));

const squeeze = (group: DockviewGroupPanel, on: boolean) =>
  group.api.setConstraints(on ? { minimumHeight: BAR, maximumHeight: BAR } : { minimumHeight: undefined, maximumHeight: undefined });

export const isMinimized = (group?: DockviewGroupPanel) => !!group && !!read(group).minimized;

export function toggleMinimize(group?: DockviewGroupPanel) {
  if (!group) return;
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

/** Constraints are not saved with a layout, so put them back after one loads. */
export function applyMinimized(api: DockviewApi) {
  api.groups.forEach((group) => {
    if (!isMinimized(group)) return;
    squeeze(group, true);
    group.api.setSize({ height: BAR });
  });
}
