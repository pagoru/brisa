import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";
import { addCard, bring, closeTaskTerminals, closeNow, editorPosition, folderOf, keepEditor, shownPath, toggleDevtools } from "./project";

Deno.test("only the terminals of tasks are closed on reopening", () => {
  const closed: string[] = [];
  const card = (id: string, contentComponent: string, params?: object) => ({
    view: { contentComponent },
    params,
    group: { id: "1", api: { location: { type: "grid" } } },
    api: { close: () => closed.push(id) },
  });
  const panels = [card("task", "terminal", { cwd: "/p" }), card("folder", "terminal", { cwd: "/p/src", plain: true }), card("plain", "terminal", {}), card("old", "terminal"), card("editor", "editor")];
  closeTaskTerminals({ panels } as unknown as DockviewApi);
  if (closed.join() !== "task") throw new Error(`closed ${closed}`);
});

Deno.test("the header shows the path from the project, or from home outside it", () => {
  const cases = [
    ["/home/me/app/src/a.ts", "src/a.ts"],
    ["/home/me/app-two/a.ts", "~/app-two/a.ts"],
    ["/opt/a.ts", "/opt/a.ts"],
  ];
  for (const [path, want] of cases) {
    const got = shownPath("/home/me/app", path);
    if (got !== want) throw new Error(`${path}: ${got}, not ${want}`);
  }
});

Deno.test("with a folder filter the header path starts at that folder", () => {
  const cases = [
    ["/p/apps/web/src/a.ts", "apps/web", "web/src/a.ts"],
    ["/p/src/a.ts", "src", "src/a.ts"],
    ["/p/apps/web2/a.ts", "apps/web", "apps/web2/a.ts"],
    ["/p/README.md", "apps/web", "README.md"],
    ["/opt/a.ts", "apps/web", "/opt/a.ts"],
  ];
  for (const [path, filter, want] of cases) {
    const got = shownPath("/p", path, filter);
    if (got !== want) throw new Error(`${path} in ${filter}: ${got}, not ${want}`);
  }
});

/** A dock of groups, each a list of kinds of cards. */
function dock(...kinds: string[][]) {
  const sized: unknown[] = [];
  const groups = kinds.map((list, i) => {
    const group = { id: `${i + 1}`, api: { location: { type: "grid" }, width: 300, setSize: (size: object) => sized.push([list[0], size]) }, panels: [] as unknown[] };
    group.panels = list.map((kind) => ({ id: kind, group, view: { contentComponent: kind } }));
    return group;
  });
  const added: unknown[] = [];
  const api = {
    groups,
    get panels() { return groups.flatMap((g) => g.panels); },
    getPanel: () => undefined,
    toJSON: () => ({ grid: { orientation: "HORIZONTAL", root: { type: "branch", data: groups.map((g) => ({ type: "leaf", data: { id: g.id } })) } } }),
    addPanel: (panel: { id: string }) => added.push(panel.id),
  };
  return { api: api as unknown as DockviewApi, group: (i: number) => groups[i] as unknown as DockviewGroupPanel, groups, added, sized };
}

Deno.test("the last file of a group with other cards leaves no empty editor, and the next file opens there", () => {
  const { api, group, groups, added } = dock(["files"], ["changes"], ["problems"]);
  keepEditor(api, group(2));
  if (added.length) throw new Error(`added ${added}`);
  const where = () => editorPosition(api) as { referenceGroup?: unknown; referencePanel?: { id: string } };
  if (where().referenceGroup !== groups[2]) throw new Error("not where the last file was");
  // Another view can have a group with the same id and other cards.
  groups[2].panels = [{ id: "stats", group: groups[2], view: { contentComponent: "stats" } }];
  if (where().referencePanel?.id !== "changes") throw new Error("an unrelated group took the file");
});

Deno.test("the empty editor comes when the group of the last file is gone, and only with no file left", () => {
  const gone = dock(["files"]);
  keepEditor(gone.api, dock([]).group(0));
  if (gone.added.join() !== "empty") throw new Error(`added ${gone.added}`);
  const other = dock(["files"], ["editor"]);
  keepEditor(other.api, dock([]).group(0));
  if (other.added.length) throw new Error(`added ${other.added}`);
});

Deno.test("an emptied group of files closes, and only the last one keeps the empty editor", () => {
  const close = (...kinds: string[][]) => {
    const { api, group, added, sized } = dock(...kinds);
    const closed: string[] = [];
    const panels = group(1).panels.map((p) => Object.assign(p, { api: { close: () => closed.push(p.id) } }));
    closeNow(api, panels);
    if (closed.join() !== kinds[1].join()) throw new Error(`closed ${closed}`);
    if (!added.length && JSON.stringify(sized) !== '[["files",{"width":300}]]') throw new Error(`sized ${JSON.stringify(sized)}`);
    return added.join();
  };
  if (close(["files"], ["editor"], ["editor"])) throw new Error("a second group of files left an empty editor");
  if (close(["files"], ["editor"], ["empty"])) throw new Error("two empty editors");
  if (close(["files"], ["editor"], ["problems"]) !== "empty") throw new Error("the last group of files closed");
});

Deno.test("in an empty view a card opens in sight, not in the stash with the cards of the other views", () => {
  const parked = { id: "stash:files", api: { location: { type: "floating" } }, panels: [] };
  const shown = { id: "1", api: { location: { type: "grid" } }, panels: [] };
  const moved: unknown[] = [];
  const card = { group: parked, api: { moveTo: (to: { group: unknown }) => moved.push(to.group) } } as unknown as IDockviewPanel;
  // The active group is in the stash, as dockview leaves it after the last card in sight closes.
  const view = (groups: unknown[]) => {
    const added: { position?: object }[] = [];
    const api = { groups, activeGroup: parked, addPanel: (p: object) => added.push(p), addGroup: () => "new" } as unknown as DockviewApi;
    addCard(api, { id: "log", component: "log" });
    addCard(api, { id: "chat", component: "chat", position: { direction: "left" } });
    bring(api, card);
    return added.map((p) => p.position as { direction?: string; referenceGroup?: unknown });
  };
  const [placed, asked] = view([parked]);
  if (placed.direction !== "right" || asked.direction !== "left") throw new Error("not in a group of its own");
  if (view([parked, shown])[0].referenceGroup !== shown) throw new Error("not with the cards in sight");
  if (moved[0] !== "new" || moved[1] !== shown) throw new Error("a parked card did not come");
});

Deno.test("Devtools that wait in another view open again below the Preview, not as its tab", () => {
  const done: string[] = [];
  const shown = { id: "main", api: { location: { type: "grid" } } };
  const parked = { id: "stash-1", api: { location: { type: "floating" } } };
  const open = (group: object) => {
    const devtools = { group, api: { close: () => done.push("close") } };
    const addPanel = (card: { position: { referenceGroup: unknown; direction: string } }) => {
      done.push(`add ${card.position.direction} ${card.position.referenceGroup === shown}`);
      return { group: {} };
    };
    const getPanel = (id: string) => (id === "devtools" ? devtools : { group: shown });
    toggleDevtools({ getPanel, addPanel } as unknown as DockviewApi, "http://x");
    return done.splice(0).join();
  };
  if (open(parked) !== "close,add below true") throw new Error("a parked one is not opened anew");
  if (open(shown) !== "close") throw new Error("one in sight is not closed");
});

Deno.test("the folder of a file, also on Windows", () => {
  const cases = [["/p/src/a.ts", "/p/src"], ["/a.ts", "/"], ["/p/a\\b.ts", "/p"], ["C:\\p\\a.ts", "C:\\p"], ["C:/p\\src\\a.ts", "C:/p\\src"], ["C:\\a.ts", "C:\\"], ["\\\\host\\share\\a.ts", "\\\\host\\share"]];
  for (const [path, want] of cases) if (folderOf(path) !== want) throw new Error(`${path}: ${folderOf(path)}`);
});
