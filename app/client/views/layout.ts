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

const TITLES: Record<string, string> = { files: "Project", tasks: "Tasks", git: "Git", settings: "Settings", preview: "Preview", stats: "Statistics" };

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

type Rect = { x: number; y: number; width: number; height: number };

/** Where each group is, as shares of the window. */
function rects(grid: Grid) {
  const found = new Map<Leaf, Rect>();
  const place = (node: Node, area: Rect, across: boolean) => {
    if (node.type === "leaf") return void found.set(node, area);
    const total = node.data.reduce((sum, child) => sum + (child.size ?? 1), 0);
    let at = 0;
    for (const child of node.data) {
      const share = (child.size ?? 1) / total;
      const part = across
        ? { ...area, x: area.x + at * area.width, width: share * area.width }
        : { ...area, y: area.y + at * area.height, height: share * area.height };
      place(child, part, !across);
      at += share;
    }
  };
  place(grid.root, { x: 0, y: 0, width: 1, height: 1 }, grid.orientation === "HORIZONTAL");
  return found;
}

/** `leaf` as a column or row against one side of the window, `share` of it wide or tall. */
function dock(grid: Grid, leaf: Leaf, across: boolean, first: boolean, share: number): Grid {
  const orientation = across ? "HORIZONTAL" : "VERTICAL";
  const total = across ? grid.width : grid.height;
  const size = Math.round(share * total);
  const root = grid.root as Branch;
  let rest: Node[] = [];
  if (grid.orientation === orientation) {
    const sum = root.data.reduce((all, child) => all + (child.size ?? 1), 0);
    rest = root.data.map((child) => ({ ...child, size: Math.round(((child.size ?? 1) / sum) * (total - size)) }));
  } else if (root.data.length) {
    rest = [{ type: "branch", size: total - size, data: root.data }];
  }
  const data = first ? [{ ...leaf, size }, ...rest] : [...rest, { ...leaf, size }];
  return { ...grid, orientation, root: { type: "branch", size: across ? grid.height : grid.width, data } };
}

const isPinned = (panel?: Panel) => panel?.params?.pinned === true;

/**
 * Pinned cards stay put: whatever a view says, they go back against the side of the window they are
 * on now, at the size they have now.
 */
export function keepPinned(result: Layout, current: Layout): Layout {
  const places = [...rects(current.grid)]
    .map(([leaf, area]) => ({ leaf, area, ids: leaf.data.views.filter((id) => isPinned(current.panels[id])) }))
    .filter((place) => place.ids.length);
  const pinned = new Set(places.flatMap((place) => place.ids));

  const panels: Record<string, Panel> = {};
  for (const [id, panel] of Object.entries(result.panels)) {
    // A mark remembered from when the view was left no longer counts.
    if (!pinned.has(id)) panels[id] = isPinned(panel) ? { ...panel, params: { ...panel.params, pinned: false } } : panel;
  }
  if (!pinned.size) return { ...result, panels };

  const hasEditor = (all: Record<string, Panel>) => Object.values(all).some((p) => kindOf(p) === "editor");
  // An editor area must not vanish because its only file is pinned elsewhere.
  let needsEditor = hasEditor(result.panels) && !hasEditor(panels);
  const strip = (node: Node): Node | null => {
    if (node.type === "branch") {
      const data = node.data.map(strip).filter((child) => child !== null);
      return data.length ? { ...node, data } : null;
    }
    let views = node.data.views.filter((id) => !pinned.has(id));
    const hadEditor = node.data.views.some((id) => result.panels[id] && kindOf(result.panels[id]) === "editor");
    if (!views.length && needsEditor && hadEditor) {
      needsEditor = false;
      panels.empty = { id: "empty", contentComponent: "empty", title: "Editor" };
      views = ["empty"];
    }
    if (!views.length) return null;
    const front = node.data.activeView;
    return { ...node, data: { ...node.data, views, activeView: front && views.includes(front) ? front : views[0] } };
  };
  let grid: Grid = { ...result.grid, root: strip(result.grid.root) ?? { type: "branch", data: [] } };

  const full = ({ area }: { area: Rect }) => area.width > 0.98 || area.height > 0.98;
  // The ones that span the whole window go last, so they stay outermost.
  [...places].sort((a, b) => Number(full(a)) - Number(full(b))).forEach(({ leaf, area, ids }, i) => {
    const tall = area.height > 0.98 && area.width <= 0.98;
    const wide = area.width > 0.98 && area.height <= 0.98;
    // Otherwise by its shape on screen: a wide strip goes top or bottom, a narrow one left or right.
    const across = tall || (!wide && area.width * current.grid.width < area.height * current.grid.height);
    const first = across ? area.x + area.width / 2 < 0.5 : area.y + area.height / 2 < 0.5;
    const front = leaf.data.activeView;
    const group: Leaf = {
      type: "leaf",
      data: { id: `pinned-${i}-${leaf.data.id}`, views: ids, activeView: front && ids.includes(front) ? front : ids[0] },
    };
    grid = dock(grid, group, across, first, across ? area.width : area.height);
    for (const id of ids) panels[id] = current.panels[id];
  });

  const groups = leaves(grid.root);
  const active = groups.find((leaf) => leaf.data.id === result.activeGroup) ?? groups[0];
  return { grid, panels, activeGroup: active.data.id };
}
