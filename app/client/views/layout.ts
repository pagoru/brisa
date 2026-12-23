/**
 * A view keeps where the kinds of cards go, not which files or terminals are open, so it works in
 * any project. Applying one moves the open cards into place and never closes an editor or terminal.
 */

type Leaf = { type: "leaf"; size?: number; data: { id: string; views: string[]; activeView?: string } };
type Branch = { type: "branch"; size?: number; data: Node[] };
type Node = Leaf | Branch;
export type Grid = { root: Node; width: number; height: number; orientation: string };
export type Panel = { id: string; contentComponent?: string; title?: string; params?: Record<string, unknown> };
/** A group floating over the cards; the stash is the one that holds the other views' cards. */
export type Float = { data: Leaf["data"]; position: Record<string, number> };
/** What dockview saves for a floating group: a lone group, or a grid when the group was split. */
type SavedFloat = Float | { grid: Grid; position: Record<string, number>; data?: undefined };
export type Layout = { grid: Grid; panels: Record<string, Panel>; activeGroup?: string; floatingGroups?: Float[] };
/** A layout as dockview saves it. */
export type Saved = Omit<Layout, "floatingGroups"> & { floatingGroups?: SavedFloat[] };

/** The floating groups that keep the cards of the other views mounted, out of sight: one for each card. */
export const STASH = "stash";
/** The height of a group's tab bar. */
const BAR = 34;

/**
 * Cards that belong to the view that opened them: terminals keep running there, so does a preview, and
 * a file keeps its text, undo history and scroll. They wait in the stash while another view is shown.
 */
const LOCAL = new Set(["terminal", "preview", "devtools", "editor", "history", "dbtable", "dbquery"]);
const isLocal = (panel?: Panel) => !!panel && LOCAL.has(panel.contentComponent ?? "");

/** Cards a view that has no place for them still keeps open, in the stash, so they return as they were. */
const KEPT = new Set(["files", "tasks", "changes", "log", "stats", "usage", "s3", "problems", "todo", "http", "requests", "docker", "ai", "database", "chat"]);
const isKept = (panel?: Panel) => !!panel && KEPT.has(panel.contentComponent ?? "");

/**
 * The floating groups as one lone group each. A floating group that was split is saved as a grid with
 * no `data`, and an empty one has nothing to keep, so neither can be read as a stash group as it is.
 */
export function floats(layout: Saved): Float[] {
  return (layout.floatingGroups ?? []).flatMap((float) => {
    const groups = float.data ? [float.data] : float.grid ? leaves(float.grid.root).map((leaf) => leaf.data) : [];
    return groups
      .filter((data) => data?.views?.length)
      .map((data) => ({ data: { ...data, id: data.id?.startsWith(STASH) ? data.id : `${STASH}:${data.views[0]}` }, position: float.position }));
  });
}

const ids = (grid: Grid) => leaves(grid.root).flatMap((leaf) => leaf.data.views);

/** What a view shows: its grid, with none of the stash. */
export function visible(layout: Layout): Layout {
  const shown = new Set(ids(layout.grid));
  const { floatingGroups: _, ...rest } = layout;
  return { ...rest, panels: Object.fromEntries(Object.entries(layout.panels).filter(([id]) => shown.has(id))) };
}

/** The layout without the cards `drop` names. */
function without(layout: Layout, drop: Set<string>): Layout {
  const panels = Object.fromEntries(Object.entries(layout.panels).filter(([id]) => !drop.has(id)));
  const root = map(layout.grid.root, (leaf) => {
    const views = leaf.data.views.filter((id) => !drop.has(id));
    const active = leaf.data.activeView;
    return { ...leaf, data: { ...leaf.data, views, activeView: active && views.includes(active) ? active : views[0] } };
  });
  return { ...layout, grid: tidy({ ...layout.grid, root }), panels };
}

const TITLES: Record<string, string> = { files: "Project", tasks: "Tasks", changes: "Changes", log: "Log", preview: "Preview", stats: "Statistics", usage: "System Usage", s3: "S3 Buckets" };

// A file's history is opened and closed like a file, so a view treats it as one.
const kindOf = (panel: Panel) =>
  panel.contentComponent === "empty" || panel.contentComponent === "history" ? "editor" : panel.contentComponent!;

const leaves = (node: Node): Leaf[] => (node.type === "leaf" ? [node] : node.data.flatMap(leaves));

const map = (node: Node, change: (leaf: Leaf) => Leaf): Node =>
  node.type === "leaf" ? change(node) : { ...node, data: node.data.map((child) => map(child, change)) };

/** The space between cards, in pixels. */
export const GAP = 6;

/**
 * Prepares a saved layout for dockview. It saves sizes without the gaps but reads them as if they
 * were included, so without this the smaller cards lose a few pixels on every load.
 */
export function spaced(layout: Layout): Layout {
  const widen = (node: Node): Node => {
    if (node.type === "leaf") return node;
    const share = (GAP * (node.data.length - 1)) / node.data.length;
    const data = node.data.map((child) => ({ ...widen(child), size: child.size && child.size + share }));
    return { ...node, data };
  };
  return { ...layout, grid: { ...layout.grid, root: widen(layout.grid.root) } };
}

/** Takes out empty groups, and the splits that are left holding a single thing. */
function tidy(grid: Grid): Grid {
  const clean = (node: Node): Node[] => {
    if (node.type === "leaf") return node.data.views.length ? [node] : [];
    const data = node.data.flatMap((child) => {
      const [kept] = clean(child);
      if (!kept) return [];
      if (kept.type === "leaf" || kept.data.length > 1) return [kept];
      const [only] = kept.data;
      if (only.type === "leaf") return [{ ...only, size: kept.size }];
      // A split inside a split of one runs the same way as `node`, so its parts join it.
      const total = only.data.reduce((sum, part) => sum + (part.size ?? 1), 0);
      return only.data.map((part) => ({ ...part, size: kept.size && ((part.size ?? 1) / total) * kept.size }));
    });
    return data.length ? [{ ...node, data }] : [];
  };
  const [root] = clean(grid.root);
  return { ...grid, root: root ?? { type: "branch", data: [] } };
}

/**
 * Older layouts have one Git card. It becomes the Changes card, or the Log card when it showed the
 * log, so a saved layout still loads.
 */
export function splitGit(layout: Layout): Layout {
  if (!Object.values(layout.panels).some((p) => p.contentComponent === "git")) return layout;
  const to = new Map<string, string>();
  const panels: Record<string, Panel> = {};
  for (const [id, panel] of Object.entries(layout.panels)) {
    if (panel.contentComponent !== "git") {
      panels[id] = panel;
      continue;
    }
    const kind = panel.params?.view === "log" ? "log" : "changes";
    const { view: _view, ...params } = panel.params ?? {};
    to.set(id, kind);
    panels[kind] ??= { ...panel, id: kind, contentComponent: kind, title: kind === "log" ? "Log" : "Changes", params };
  }
  const root = map(layout.grid.root, (leaf) => {
    const views = [...new Set(leaf.data.views.map((id) => to.get(id) ?? id))];
    const active = leaf.data.activeView && (to.get(leaf.data.activeView) ?? leaf.data.activeView);
    return { ...leaf, data: { ...leaf.data, views, activeView: active && views.includes(active) ? active : views[0] } };
  });
  return { ...layout, grid: { ...layout.grid, root }, panels };
}

/** Settings was a card once; it is a dialog now, so a saved layout loses it. */
export function withoutSettings(layout: Layout): Layout {
  const gone = new Set(Object.values(layout.panels).filter((p) => p.contentComponent === "settings").map((p) => p.id));
  if (gone.size === 0) return layout;
  const panels = Object.fromEntries(Object.entries(layout.panels).filter(([id]) => !gone.has(id)));
  const root = map(layout.grid.root, (leaf) => {
    const views = leaf.data.views.filter((id) => !gone.has(id));
    const active = leaf.data.activeView;
    return { ...leaf, data: { ...leaf.data, views, activeView: active && views.includes(active) ? active : views[0] } };
  });
  return { ...layout, grid: tidy({ ...layout.grid, root }), panels };
}

/** A layout for when the preview is turned off: no Preview or Devtools card, shown or in the stash. */
export function withoutCards(layout: Layout, cards: string[]): Layout {
  const gone = new Set(Object.values(layout.panels).filter((p) => cards.includes(p.contentComponent ?? "")).map((p) => p.id));
  if (gone.size === 0) return layout;
  const result = without(layout, gone);
  if (!layout.floatingGroups) return result;
  return { ...result, floatingGroups: floats(layout).filter((float) => !float.data.views.some((id) => gone.has(id))) };
}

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
export function applyGrid(saved: Grid, current: Layout, newTerminal: () => Panel): Layout {
  // A view saved with the old Git card shows Changes there.
  const named = (k?: string) => (k === "git" ? "changes" : k);
  const grid = { ...saved, root: map(saved.root, (leaf) => ({ ...leaf, data: { ...leaf.data, views: [...new Set(leaf.data.views.map((k) => named(k)!))], activeView: named(leaf.data.activeView) } })) };
  const slots = leaves(grid.root);
  const ordered = leaves(current.grid.root).flatMap((leaf) => leaf.data.views);
  const open = (kind: string) =>
    ordered.filter((id) => current.panels[id].contentComponent !== "empty" && kindOf(current.panels[id]) === kind);
  const groupOf = new Map(leaves(current.grid.root).flatMap((l) => l.data.views.map((id) => [id, l.data.id])));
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

  // Editors and terminals stay in their group when the view has it. The others fill the groups
  // still empty, and the last group takes the rest.
  const spread = (kind: string, make: () => Panel) => {
    const wanting = slots.filter((leaf) => leaf.data.views.includes(kind));
    const ids = open(kind);
    const mine = wanting.map((leaf) => ids.filter((id) => groupOf.get(id) === leaf.data.id));
    if (wanting.length) {
      const rest = ids.filter((id) => !mine.some((list) => list.includes(id)));
      for (const list of mine) if (!list.length && rest.length) list.push(rest.shift()!);
      mine[mine.length - 1].push(...rest);
    }
    wanting.forEach((leaf, i) => {
      if (mine[i].length) mine[i].forEach((id) => add(leaf, current.panels[id]));
      else add(leaf, make());
    });
    if (wanting.length) return;
    // No place for them in this view: they stay, as tabs beside the main content.
    const home = slots.find((leaf) => !leaf.data.views.some((v) => v === "files" || v === "tasks")) ?? slots[0];
    ids.forEach((id) => add(home, current.panels[id]));
  };

  // These cards are open once: a view that lists one in several groups gets it in the first.
  for (const leaf of slots) {
    for (const kind of leaf.data.views) {
      if (kind in TITLES && !panels[kind]) add(leaf, current.panels[kind] ?? { id: kind, contentComponent: kind, title: TITLES[kind] });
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
  const placed = tidy({ ...grid, root });
  return keepPreview({ grid: placed, panels, activeGroup: leaves(placed.root)[0]?.data.id }, current);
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
  // Terminals are shared by all views, so closed ones are dropped. Files opened meanwhile join the view, so
  // none is unmounted and loaded again from scratch; files left in the view open again.
  const shared = (panel?: Panel) => ["terminal", "editor", "history"].includes(panel?.contentComponent ?? "");
  const isTerminal = (panel?: Panel) => panel?.contentComponent === "terminal";
  const live = Object.values(current.panels).filter(shared);
  const known = new Set(leaves(saved.grid.root).flatMap((leaf) => leaf.data.views));
  const added = live.filter((panel) => !known.has(panel.id));
  const holds = (test: (panel?: Panel) => boolean) => (leaf: Leaf) => leaf.data.views.some((id) => test(saved.panels[id]));
  const notSide = (leaf: Leaf) => !leaf.data.views.some((id) => id === "files" || id === "tasks");
  const homes = (test: (panel?: Panel) => boolean) =>
    leaves(saved.grid.root).find(holds(test)) ?? leaves(saved.grid.root).find(notSide) ?? leaves(saved.grid.root)[0];
  const home = homes(isTerminal);
  const editors = homes((panel) => !!panel && shared(panel) && !isTerminal(panel));
  const panels: Record<string, Panel> = {};

  const keep = (node: Node): Node => {
    if (node.type === "branch") return { ...node, data: node.data.map(keep) };
    const kept = node.data.views.filter((id) => !isTerminal(saved.panels[id]) || live.some((p) => p.id === id));
    const mine = added.filter((p) => (isTerminal(p) ? node === home : node === editors));
    const views = [...kept, ...mine.map((p) => p.id)];
    for (const id of views) panels[id] = saved.panels[id] ?? current.panels[id];
    const front = node.data.activeView;
    return { ...node, data: { ...node.data, views, activeView: front && views.includes(front) ? front : views[0] } };
  };

  const grid = tidy({ ...saved.grid, root: keep(saved.grid.root) });
  const groups = leaves(grid.root);
  const active = groups.find((leaf) => leaf.data.id === saved.activeGroup) ?? groups[0];
  return active ? keepPreview({ grid, panels, activeGroup: active.data.id }, current) : null;
}

/**
 * What showing a view puts on screen. It comes back as it was left (`left`), unless it is pinned:
 * then it always has its saved arrangement, holding the files that were open in it.
 *
 * Terminals and previews live in the view that opened them. The Project, Tasks, Changes, Log, Statistics, Problems and HTTP cards are kept too, when a view has no place for them (`others` are the other views as they
 * were left). Theirs are not shown here but not closed either: they wait in the stash, mounted.
 */
export function arrange(
  view: { grid: Grid; pinned?: boolean },
  left: Layout | undefined,
  live: Saved,
  newTerminal: () => Panel,
  others: Layout[] = [],
  /** How big each open card is, so a parked one keeps its size and its page does not reflow. */
  sizes: Record<string, { width: number; height: number }> = {},
): Layout {
  const theirs = new Set(others.flatMap((layout) => ids(layout.grid)));
  const parked = floats(live).filter((float) => float.data.id.startsWith(STASH)).flatMap((float) => float.data.views);
  const foreign = new Set(
    Object.values(live.panels).filter((panel) => isLocal(panel) && theirs.has(panel.id)).map((panel) => panel.id),
  );
  // What was parked and is not another view's comes back to the group that has the code.
  const back = parked.filter((id) => !foreign.has(id) && live.panels[id]);
  const { floatingGroups: _, ...rest } = live;
  let current: Layout = without(rest, foreign);
  if (back.length) {
    const home = leaves(current.grid.root)[0];
    if (home) {
      const root = map(current.grid.root, (leaf) =>
        leaf === home ? { ...leaf, data: { ...leaf.data, views: [...leaf.data.views, ...back] } } : leaf);
      current = { ...current, grid: { ...current.grid, root } };
    }
  }
  const saved = left && restore(left, current);
  const result = saved && !view.pinned ? saved : applyGrid(view.grid, saved || current, newTerminal);
  // Whatever the result does not show stays open, in the stash.
  const shown = new Set(ids(result.grid));
  const hidden = [
    ...foreign,
    ...Object.keys(live.panels).filter((id) => (isLocal(live.panels[id]) || isKept(live.panels[id])) && !shown.has(id) && !foreign.has(id)),
  ];
  const keep = [...new Set(hidden)].filter((id) => !shown.has(id));
  if (!keep.length) return result;
  return {
    ...result,
    panels: { ...result.panels, ...Object.fromEntries(keep.map((id) => [id, live.panels[id]])) },
    floatingGroups: keep.map((id) => {
      const size = sizes[id] ?? { width: 480, height: 320 };
      return {
        data: { id: `${STASH}:${id}`, views: [id], activeView: id },
        position: { left: 0, top: 0, width: size.width, height: size.height + BAR },
      };
    }),
  };
}
