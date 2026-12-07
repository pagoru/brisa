import { applyGrid, keepPinned, restore, toGrid, type Layout, type Panel } from "./layout";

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
  same(views(result), [["git", "t1"], ["/p/a.ts", "/p/b.ts"]]);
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

Deno.test("a pinned card stays against its side, at its size", () => {
  const pinned: Panel = { id: "t1", contentComponent: "terminal", params: { pinned: true } };
  const sized = (size: number, group: ReturnType<typeof leaf>) => ({ ...group, size });
  // The terminal is the right quarter of the window.
  const now = layout([card("a", "editor"), pinned], sized(75, leaf("1", "a")), sized(25, leaf("2", "t1")));
  const view = layout([card("files", "files"), card("a", "editor")], sized(20, leaf("1", "files")), sized(80, leaf("2", "a")));
  const result = keepPinned(view, now);
  same(views(result), [["files"], ["a"], ["t1"]]);
  same((result.grid.root as { data: { size: number }[] }).data.map((l) => l.size), [15, 60, 25]);
  // Against the bottom of a view laid out sideways: it wraps the whole view.
  const below: Layout = { ...now, grid: { ...now.grid, orientation: "VERTICAL" } };
  const wrapped = keepPinned(view, below).grid;
  same(wrapped.orientation, "VERTICAL");
  same((wrapped.root as { data: unknown[] }).data.length, 2);
});

Deno.test("a pinned file keeps the editor area of the view", () => {
  const pinned: Panel = { id: "a", contentComponent: "editor", params: { pinned: true } };
  const now = layout([pinned, card("git", "git")], leaf("1", "a"), leaf("2", "git"));
  const view = layout([card("files", "files"), card("a", "editor")], leaf("1", "files"), leaf("2", "a"));
  same(views(keepPinned(view, now)), [["a"], ["files"], ["empty"]]);
});
