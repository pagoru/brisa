import type { DockviewApi } from "dockview-react";
import { closeTaskTerminals } from "./project";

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
