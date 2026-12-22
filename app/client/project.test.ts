import type { DockviewApi } from "dockview-react";
import { closeTaskTerminals, shownPath } from "./project";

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
