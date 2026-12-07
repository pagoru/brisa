/**
 * A view keeps where the kinds of cards go, not which files or terminals are open, so it works in
 * any project. Applying one moves the open cards into place and never closes an editor or terminal.
 */

type Leaf = { type: "leaf"; size?: number; data: { id: string; views: string[]; activeView?: string } };
type Branch = { type: "branch"; size?: number; data: Node[] };
type Node = Leaf | Branch;
export type Grid = { root: Node; width: number; height: number; orientation: string };
export type Panel = { id: string; contentComponent?: string; title?: string; params?: Record<string, unknown> };
export type Layout = { grid: Grid; panels: Record<string, Panel>; activeGroup?: string };

const TITLES: Record<string, string> = { files: "Project", tasks: "Tasks", git: "Git", settings: "Settings", preview: "Preview" };

const kindOf = (panel: Panel) => (panel.contentComponent === "empty" ? "editor" : panel.contentComponent!);

const leaves = (node: Node): Leaf[] => (node.type === "leaf" ? [node] : node.data.flatMap(leaves));

const map = (node: Node, change: (leaf: Leaf) => Leaf): Node =>
  node.type === "leaf" ? change(node) : { ...node, data: node.data.map((child) => map(child, change)) };

/** The current layout as a view: every group lists kinds of cards. */
export function toGrid({ grid, panels }: Layout): Grid {
  const root = map(grid.root, (leaf) => {
    const kinds = [...new Set(leaf.data.views.map((id) => kindOf(panels[id])))];
    const active = panels[leaf.data.activeView ?? ""];
    return { ...leaf, data: { id: leaf.data.id, views: kinds, activeView: active ? kindOf(active) : kinds[0] } };
  });
  // JSON keeps the stored view free of anything the layout shares by reference.
  return JSON.parse(JSON.stringify({ ...grid, root }));
}

/** The layout that shows the cards of `current` the way `grid` places them. */
export function applyGrid(grid: Grid, current: Layout, newTerminal: () => Panel): Layout {
  const slots = leaves(grid.root);
  const ordered = leaves(current.grid.root).flatMap((leaf) => leaf.data.views);
  const open = (component: string) => ordered.filter((id) => current.panels[id].contentComponent === component);
  const panels: Record<string, Panel> = {};
  const content = new Map<Leaf, string[]>(slots.map((leaf) => [leaf, []]));
  const add = (leaf: Leaf, panel: Panel) => {
    panels[panel.id] = panel;
    content.get(leaf)!.push(panel.id);
  };

  let empties = 0;
  const emptyEditor = () => {
    const id = ++empties === 1 ? "empty" : `empty-${empties}`;
    return { id, contentComponent: "empty", title: "Editor" };
  };

  // Editors and terminals: one per group that wants them, the last group takes the rest.
  const spread = (kind: string, make: () => Panel) => {
    const wanting = slots.filter((leaf) => leaf.data.views.includes(kind));
    const ids = open(kind);
    wanting.forEach((leaf, i) => {
      const mine = i < wanting.length - 1 ? ids.slice(i, i + 1) : ids.slice(i);
      if (mine.length) mine.forEach((id) => add(leaf, current.panels[id]));
      else add(leaf, make());
    });
    if (wanting.length) return;
    // No place for them in this view: they stay, as tabs beside the main content.
    const home = slots.find((leaf) => !leaf.data.views.some((v) => v === "files" || v === "tasks")) ?? slots[0];
    ids.forEach((id) => add(home, current.panels[id]));
  };

  for (const leaf of slots) {
    for (const kind of leaf.data.views) {
      if (kind in TITLES) add(leaf, current.panels[kind] ?? { id: kind, contentComponent: kind, title: TITLES[kind] });
    }
  }
  spread("editor", emptyEditor);
  spread("terminal", newTerminal);

  const root = map(grid.root, (leaf) => {
    const views = content.get(slots.find((slot) => slot.data.id === leaf.data.id)!)!;
    // Keep the card that was in front in front, else the one the view had in front.
    const front = leaves(current.grid.root).map((l) => l.data.activeView).find((id) => id && views.includes(id));
    const wanted = views.find((id) => kindOf(panels[id]) === leaf.data.activeView);
    const kept = front && kindOf(panels[front]) === leaf.data.activeView ? front : wanted;
    return { ...leaf, data: { id: leaf.data.id, views, activeView: kept ?? views[0] } };
  });
  return keepPreview({ grid: { ...grid, root }, panels, activeGroup: slots[0]?.data.id }, current);
}

/**
 * An open Web Preview is never closed by a view: closing it would load the page again. Where a view
 * has no place for it, it stays as a tab behind the main content.
 */
function keepPreview(result: Layout, current: Layout): Layout {
  const preview = current.panels.preview;
  if (!preview || result.panels.preview) return result;
  const slots = leaves(result.grid.root);
  const home = slots.find((leaf) => !leaf.data.views.some((id) => id === "files" || id === "tasks")) ?? slots[0];
  const root = map(result.grid.root, (leaf) =>
    leaf === home ? { ...leaf, data: { ...leaf.data, views: [...leaf.data.views, "preview"] } } : leaf);
  return { ...result, grid: { ...result.grid, root }, panels: { ...result.panels, preview } };
}

/**
 * A view as it was left in this project: its cards, files, sizes and tabs. Terminals are running
 * programs shared by all views, so closed ones are dropped and new ones are added. `null` when
 * nothing of it is left.
 */
export function restore(saved: Layout, current: Layout): Layout | null {
  const isTerminal = (panel?: Panel) => panel?.contentComponent === "terminal";
  const live = Object.values(current.panels).filter(isTerminal);
  const known = new Set(leaves(saved.grid.root).flatMap((leaf) => leaf.data.views));
  const added = live.filter((panel) => !known.has(panel.id));
  const home = leaves(saved.grid.root).find((leaf) => leaf.data.views.some((id) => isTerminal(saved.panels[id])))
    ?? leaves(saved.grid.root).find((leaf) => !leaf.data.views.some((id) => id === "files" || id === "tasks"))
    ?? leaves(saved.grid.root)[0];
  const panels: Record<string, Panel> = {};

  const keep = (node: Node): Node | null => {
    if (node.type === "branch") {
      const data = node.data.map(keep).filter((child) => child !== null);
      return data.length ? { ...node, data } : null;
    }
    const kept = node.data.views.filter((id) => !isTerminal(saved.panels[id]) || live.some((p) => p.id === id));
    const views = node === home ? [...kept, ...added.map((p) => p.id)] : kept;
    if (!views.length) return null;
    for (const id of views) panels[id] = saved.panels[id] ?? current.panels[id];
    const front = node.data.activeView;
    return { ...node, data: { ...node.data, views, activeView: front && views.includes(front) ? front : views[0] } };
  };

  const root = keep(saved.grid.root);
  if (!root) return null;
  const active = leaves(root).find((leaf) => leaf.data.id === saved.activeGroup) ?? leaves(root)[0];
  return keepPreview({ grid: { ...saved.grid, root }, panels, activeGroup: active.data.id }, current);
}
