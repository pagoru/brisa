import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { closeTaskTerminals, closeNow, editorPosition, keepEditor, shownPath } from "./project";

Deno.test("only the terminals of tasks are closed on reopening", () => {
  const closed: string[] = [];
  const card = (id: string, contentComponent: string, params?: object) => ({
    view: { contentComponent },
    params,
    api: { close: () => closed.push(id) },
  });
  const panels = [card("task", "terminal", { cwd: "/p" }), card("plain", "terminal", {}), card("old", "terminal"), card("editor", "editor")];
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
