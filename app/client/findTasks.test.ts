import { findTasks } from "./findTasks.ts";

Deno.test("knows where each task is written", () => {
  const content = `{
  "name": "dev",
  "scripts": {
    "dev": "vite",
    "a.b": "x"
  }
}`;
  const [group] = findTasks("/p", [{ dir: "/p", name: "package.json", content }]);
  const found = group.tasks.map((t) => `${t.source.path}:${t.source.line}:${t.source.column}`);
  if (found.join(" ") !== "/p/package.json:4:4 /p/package.json:5:4") throw new Error(found.join(" "));
});
