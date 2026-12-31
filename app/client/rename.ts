/** What follows a renamed file or folder: open tabs, saved views, expanded folders and drafts. */
import type { DockviewApi } from "dockview-react";
import type { Layout, Panel } from "./views/layout";

export const within = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

/** `path` after `from` became `to`, or `path` itself when the rename left it alone. */
export const renamed = (path: string, from: string, to: string) =>
  within(path, from) ? to + path.slice(from.length) : path;

const name = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** An editor or a file's history under its new name. Other cards come back as they are. */
function renamedPanel(panel: Panel, from: string, to: string): Panel {
  const key = panel.contentComponent === "editor" ? "path" : panel.contentComponent === "history" ? "file" : "";
  const old = panel.params?.[key];
  if (typeof old !== "string" || !within(old, from)) return panel;
  const path = renamed(old, from, to);
  const params = { ...panel.params, [key]: path };
  delete (params as Record<string, unknown>).goto;
  return key === "path"
    ? { ...panel, id: path, title: name(path), params }
    : { ...panel, id: `history:${path}`, title: `History: ${name(path)}`, params };
}

/** A layout that is not on screen, such as a view left in the background. */
export function renamedLayout(layout: Layout, from: string, to: string): Layout {
  const ids = new Map<string, string>();
  const panels: Record<string, Panel> = {};
  for (const [id, panel] of Object.entries(layout.panels)) {
    const next = renamedPanel(panel, from, to);
    ids.set(id, next.id);
    panels[next.id] = next;
  }
  const id = (old: string) => ids.get(old) ?? old;
  const walk = (node: Layout["grid"]["root"]): Layout["grid"]["root"] => {
    if (node.type === "branch") return { ...node, data: node.data.map(walk) };
    const { views, activeView } = node.data;
    return { ...node, data: { ...node.data, views: views.map(id), activeView: activeView && id(activeView) } };
  };
  return { ...layout, grid: { ...layout.grid, root: walk(layout.grid.root) }, panels };
}

/** A tab's id is its path and cannot change, so a new tab takes the old one's place. */
export function renameTabs(api: DockviewApi, from: string, to: string) {
  let front = api.activePanel?.id;
  for (const old of [...api.panels]) {
    const before = { id: old.id, contentComponent: old.view.contentComponent, params: old.params };
    const next = renamedPanel(before, from, to);
    if (next.id === old.id) continue;
    const shown = old.group.activePanel === old;
    api.addPanel({
      id: next.id,
      component: next.contentComponent!,
      title: next.title,
      params: next.params,
      position: { referencePanel: old, direction: "within", index: old.group.panels.indexOf(old) },
      inactive: !shown,
    });
    if (front === old.id) front = next.id;
    old.api.close();
  }
  if (front) api.getPanel(front)?.api.setActive();
}

/** Unsaved text and the Markdown view are remembered by path. */
export function renameStored(from: string, to: string) {
  for (const prefix of ["brisa.draft:", "brisa.markdown:"]) {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix) || !within(key.slice(prefix.length), from)) continue;
      localStorage.setItem(prefix + renamed(key.slice(prefix.length), from, to), localStorage.getItem(key)!);
      localStorage.removeItem(key);
    }
  }
}

export function renameExpanded(expanded: Set<string>, from: string, to: string) {
  for (const kept of [...expanded]) {
    // A first row that was closed is kept with this mark, as in treeKeys.ts of the Project card.
    const mark = kept.startsWith("closed:") ? "closed:" : "";
    const path = kept.slice(mark.length);
    if (!within(path, from)) continue;
    expanded.delete(kept);
    expanded.add(mark + renamed(path, from, to));
  }
}

/** Sent after a rename, for what the tree cannot reach. */
export type Renamed = { root: string; from: string; to: string };
