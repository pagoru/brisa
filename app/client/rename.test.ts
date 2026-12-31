import { renameExpanded, renamed, renamedLayout } from "./rename.ts";

const same = (actual: unknown, expected: unknown) => {
  const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== e) throw new Error(`${a} is not ${e}`);
};

Deno.test("renames a file and what is inside a folder, not its neighbors", () => {
  same(["/p/src", "/p/src/a.ts", "/p/src2/a.ts"].map((p) => renamed(p, "/p/src", "/p/lib")), [
    "/p/lib",
    "/p/lib/a.ts",
    "/p/src2/a.ts",
  ]);
});

Deno.test("renames the tabs of a view left in the background", () => {
  const layout = {
    grid: {
      width: 1,
      height: 1,
      orientation: "HORIZONTAL",
      root: {
        type: "branch" as const,
        data: [{ type: "leaf" as const, data: { id: "1", views: ["/p/a.ts", "history:/p/a.ts"], activeView: "/p/a.ts" } }],
      },
    },
    panels: {
      "/p/a.ts": { id: "/p/a.ts", contentComponent: "editor", title: "a.ts", params: { path: "/p/a.ts", cursor: 3 } },
      "history:/p/a.ts": { id: "history:/p/a.ts", contentComponent: "history", params: { file: "/p/a.ts" } },
    },
  };
  const result = renamedLayout(layout, "/p/a.ts", "/p/b.ts");
  same(result.grid.root, {
    type: "branch",
    data: [{ type: "leaf", data: { id: "1", views: ["/p/b.ts", "history:/p/b.ts"], activeView: "/p/b.ts" } }],
  });
  same(result.panels["/p/b.ts"], { id: "/p/b.ts", contentComponent: "editor", title: "b.ts", params: { path: "/p/b.ts", cursor: 3 } });
  same(result.panels["history:/p/b.ts"].params, { file: "/p/b.ts" });
});

Deno.test("a folder closed as the first row stays closed under its new name", () => {
  const expanded = new Set(["closed:/p/lib", "closed:/p"]);
  renameExpanded(expanded, "/p/lib", "/p/core");
  same([...expanded], ["closed:/p", "closed:/p/core"]);
});
