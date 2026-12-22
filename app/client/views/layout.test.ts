import { applyGrid, arrange, restore, spaced, splitGit, toGrid, visible as visibleOf, withoutCards, withoutSettings, type Layout, type Panel, type Saved } from "./layout";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};

const leaf = (id: string, ...views: string[]) => ({ type: "leaf" as const, data: { id, views, activeView: views[0] } });
const layout = (panels: Panel[], ...groups: ReturnType<typeof leaf>[]): Layout => ({
  grid: { root: { type: "branch", data: groups }, width: 100, height: 100, orientation: "HORIZONTAL" },
  panels: Object.fromEntries(panels.map((p) => [p.id, p])),
});
const card = (id: string, contentComponent: string): Panel => ({ id, contentComponent });
const views = (result: Layout) => (result.grid.root as { data: { data: { views: string[] } }[] }).data.map((l) => l.data.views);
const terminal = () => card("new", "terminal");

const coding = layout(
  [card("files", "files"), card("/p/a.ts", "editor"), card("/p/b.ts", "editor"), card("t1", "terminal")],
  leaf("1", "files"),
  leaf("2", "/p/a.ts", "/p/b.ts"),
  leaf("3", "t1"),
);

Deno.test("a view keeps kinds of cards, not what is open", () => {
  same(views({ grid: toGrid(coding), panels: {} }), [["files"], ["editor"], ["terminal"]]);
});

Deno.test("applying moves the open editors and terminals into place", () => {
  const view = toGrid(layout([card("git", "git"), card("e", "empty")], leaf("1", "git"), leaf("2", "e")));
  const result = applyGrid(view, coding, terminal);
  // The view has no terminal, so the running one stays as a tab. The file tree closes.
  same(views(result), [["changes", "t1"], ["/p/a.ts", "/p/b.ts"]]);
});

Deno.test("applying to a project with nothing open adds an empty editor and a terminal", () => {
  const bare = layout([card("files", "files")], leaf("1", "files"));
  same(views(applyGrid(toGrid(coding), bare, terminal)), [["files"], ["empty"], ["new"]]);
});

Deno.test("a view comes back as it was left, with the terminals running now", () => {
  const now = layout([card("git", "git"), card("t2", "terminal")], leaf("1", "git"), leaf("2", "t2"));
  const result = restore(coding, now)!;
  // t1 was closed meanwhile, so t2 takes its place; the files are open again.
  same(views(result), [["files"], ["/p/a.ts", "/p/b.ts"], ["t2"]]);
  const none = layout([card("git", "git")], leaf("1", "git"));
  same(views(restore(coding, none)!), [["files"], ["/p/a.ts", "/p/b.ts"]]);
});

Deno.test("an open web preview stays, behind the main content", () => {
  const now = layout([card("a", "editor"), card("preview", "preview")], leaf("1", "a"), leaf("2", "preview"));
  const view = toGrid(layout([card("files", "files"), card("e", "empty")], leaf("1", "files"), leaf("2", "e")));
  same(views(applyGrid(view, now, terminal)), [["files"], ["a", "preview"]]);
  same(views(restore(coding, now)!), [["files"], ["/p/a.ts", "/p/b.ts", "preview"]]);
});

Deno.test("a file opened in another view joins a view that comes back", () => {
  const now = layout([card("/p/a.ts", "editor"), card("/p/z.ts", "editor")], leaf("1", "/p/a.ts", "/p/z.ts"));
  same(views(restore(coding, now)!), [["files"], ["/p/a.ts", "/p/b.ts", "/p/z.ts"]]);
});

Deno.test("files stay in the view that opened them and wait in the stash", () => {
  const a = layout([card("/p/a.ts", "editor"), card("/p/z.ts", "editor")], leaf("1", "/p/a.ts", "/p/z.ts"));
  // The other view was left with a.ts; z.ts was opened here, in the shown view.
  const other = layout([card("/p/a.ts", "editor")], leaf("1", "/p/a.ts"));
  const view = { grid: toGrid(layout([card("e", "empty")], leaf("1", "e"))) };
  const result = arrange(view, undefined, a, terminal, [other]);
  same(views(result).flat().includes("/p/a.ts"), false);
  same(views(result).flat().includes("/p/z.ts"), true);
  same(result.floatingGroups?.map((f) => f.data.views), [["/p/a.ts"]]);
});

const sized = <T>(size: number, node: T) => ({ ...node, size });
const sizes = (result: Layout) => (result.grid.root as { data: { size: number }[] }).data.map((n) => n.size);

Deno.test("sizes get their share of the gaps before loading", () => {
  const saved = layout([card("files", "files"), card("a", "editor")], sized(20, leaf("1", "files")), sized(74, leaf("2", "a")));
  same(sizes(spaced(saved)), [23, 77]);
  same(sizes(saved), [20, 74]);
});

Deno.test("a split left with one card is folded away", () => {
  const column = { type: "branch" as const, size: 30, data: [sized(60, leaf("1", "t1")), sized(40, leaf("3", "tasks"))] };
  const saved = layout([card("t1", "terminal"), card("tasks", "tasks"), card("a", "editor")], sized(70, leaf("2", "a")));
  (saved.grid.root as { data: unknown[] }).data.unshift(column);
  const closed = restore(saved, layout([card("a", "editor")], leaf("1", "a")))!;
  same(views(closed), [["tasks"], ["a"]]);
  same(sizes(closed), [30, 70]);
});

Deno.test("a pinned view comes back with its saved arrangement and the files left in it", () => {
  const view = { grid: toGrid(coding), pinned: true };
  // Left with the tree closed and the files in one group.
  const left = layout([card("/p/c.ts", "editor"), card("t1", "terminal")], leaf("2", "/p/c.ts"), leaf("3", "t1"));
  const now = layout([card("git", "git"), card("t1", "terminal")], leaf("1", "git"), leaf("2", "t1"));
  same(views(arrange(view, left, now, terminal)), [["files"], ["/p/c.ts"], ["t1"]]);
  same(views(arrange({ ...view, pinned: false }, left, now, terminal)), [["/p/c.ts"], ["t1"]]);
});

Deno.test("a file history stays open, with the files", () => {
  const now = layout([card("history:/p/a.ts", "history")], leaf("9", "history:/p/a.ts"));
  same(views(applyGrid(toGrid(coding), now, terminal)), [["files"], ["history:/p/a.ts"], ["new"]]);
});

Deno.test("files stay in their group when the view has it", () => {
  const split = layout([card("a", "editor"), card("b", "editor")], leaf("1", "a"), leaf("2", "b"));
  const now = layout([card("a", "editor"), card("b", "editor"), card("c", "editor")], leaf("1", "a", "c"), leaf("2", "b"));
  same(views(applyGrid(toGrid(split), now, terminal)), [["a", "c"], ["b"]]);
});

Deno.test("an old layout with the Git card opens as Changes, or Log when it showed the log", () => {
  const old = layout(
    [{ ...card("git", "git"), params: { view: "log", focus: 1 } }, card("t1", "terminal")],
    leaf("1", "git", "t1"),
  );
  const result = splitGit(old);
  same(views(result), [["log", "t1"]]);
  same(result.panels.log.params, { focus: 1 });
  same(result.panels.log.contentComponent, "log");
  same(splitGit(layout([card("git", "git")], leaf("1", "git"))).panels.changes.contentComponent, "changes");
});

Deno.test("a view saved with the Git card shows Changes", () => {
  const result = applyGrid(toGrid(layout([card("git", "git")], leaf("1", "git"))), coding, terminal);
  same(views(result)[0][0], "changes");
});

Deno.test("a saved Settings card is dropped, with the group it leaves empty", () => {
  const saved = layout([card("settings", "settings"), card("a", "editor")], leaf("1", "settings"), leaf("2", "a"));
  const result = withoutSettings(saved);
  same(views(result), [["a"]]);
  same(Object.keys(result.panels), ["a"]);
  same(withoutSettings(coding), coding);
});

Deno.test("a card a view lists in two groups is open once, in the first", () => {
  const twice = toGrid(layout([card("tasks", "tasks"), card("e", "empty")], leaf("1", "tasks"), leaf("2", "e", "tasks")));
  const result = applyGrid(twice, coding, terminal);
  same(views(result).flat().filter((id) => id === "tasks"), ["tasks"]);
});

Deno.test("a terminal stays in the stash while another view is shown, and comes back with its view", () => {
  const a = layout([card("files", "files"), card("t1", "terminal")], leaf("1", "files"), leaf("2", "t1"));
  const b = toGrid(layout([card("files", "files"), card("e", "empty"), card("x", "terminal")], leaf("1", "files"), leaf("2", "e"), leaf("3", "x")));
  // From view A to view B: A's terminal is not shown in B but is kept, mounted.
  const inB = arrange({ grid: b }, undefined, a, terminal, [a]);
  same(views(inB).flat().includes("t1"), false);
  same(inB.floatingGroups?.[0].data.views, ["t1"]);
  // B has its own terminal, which is not A's.
  same(views(inB).flat().includes("new"), true);
  // Back to A: its terminal returns from the stash and B's goes in.
  const live: Layout = { ...inB, panels: { ...inB.panels, new: card("new", "terminal") } };
  const back = arrange({ grid: toGrid(a) }, a, live, terminal, [visibleOf(live)]);
  same(views(back).flat().includes("t1"), true);
  same(views(back).flat().includes("new"), false);
  same(back.floatingGroups?.[0].data.views, ["new"]);
});

Deno.test("Changes and the Project card stay in the stash when a view has no place for them, and come back", () => {
  const a = layout([card("files", "files"), card("changes", "changes"), card("e", "empty")], leaf("1", "files"), leaf("2", "changes", "e"));
  const b = toGrid(layout([card("e", "empty")], leaf("1", "e")));
  const inB = arrange({ grid: b }, undefined, a, terminal, [a]);
  same(views(inB).flat().includes("changes"), false);
  same(inB.floatingGroups?.map((f) => f.data.views[0]).sort(), ["changes", "files"]);
  const back = arrange({ grid: toGrid(a) }, a, { ...inB }, terminal, [visibleOf(inB)]);
  same(views(back).flat().includes("changes"), true);
  same(views(back).flat().includes("files"), true);
  same(back.floatingGroups, undefined);
});

Deno.test("a split or empty floating group is read like the others, not as a crash", () => {
  const a = layout([card("files", "files"), card("e", "empty")], leaf("1", "files"), leaf("2", "e"));
  const live: Saved = {
    ...a,
    panels: { ...a.panels, t1: card("t1", "terminal"), t2: card("t2", "terminal") },
    floatingGroups: [
      { grid: { root: { type: "branch", data: [leaf("g1", "t1"), leaf("g2", "t2")] }, width: 1, height: 1, orientation: "HORIZONTAL" }, position: { left: 0, top: 0, width: 10, height: 10 } },
      { grid: { root: { type: "branch", data: [] }, width: 1, height: 1, orientation: "HORIZONTAL" }, position: {} },
    ],
  };
  const back = arrange({ grid: toGrid(a) }, undefined, live, terminal, []);
  same(views(back).flat().includes("t1") && views(back).flat().includes("t2"), true);
});

Deno.test("turning the preview off takes its cards out of a layout, the stash too", () => {
  const a = layout([card("files", "files"), card("e", "empty"), card("preview", "preview")], leaf("1", "files"), leaf("2", "preview", "e"));
  same(views(withoutCards(a, ["preview", "devtools"])), [["files"], ["e"]]);
  same(Object.keys(withoutCards(a, ["preview", "devtools"]).panels), ["files", "e"]);
  const alone = layout([card("e", "empty"), card("preview", "preview"), card("devtools", "devtools")], leaf("1", "e"), leaf("2", "preview"), leaf("3", "devtools"));
  same(Object.keys(withoutCards(alone, ["preview", "devtools"]).panels), ["e"]);
  const float = (id: string) => ({ data: leaf(`stash:${id}`, id).data, position: {} });
  const stashed: Layout = { ...a, panels: { ...a.panels, t: card("t", "terminal"), devtools: card("devtools", "devtools") }, floatingGroups: [float("devtools"), float("t")] };
  same(withoutCards(stashed, ["preview", "devtools"]).floatingGroups?.map((f) => f.data.views), [["t"]]);
  const none = layout([card("e", "empty")], leaf("1", "e"));
  same(withoutCards(none, ["preview", "devtools"]) === none, true);
});
