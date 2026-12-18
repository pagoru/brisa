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

Deno.test("Cargo packages build and test, and run when they have a program", () => {
  const at = (dir: string, name: string, content = "") => ({ dir, name, content });
  const groups = findTasks("/p", [
    at("/p", "package.json", '{"scripts":{"build":"vite"}}'),
    at("/p", "Cargo.toml", '[workspace]\nmembers = ["a", "b"]'),
    at("/p/a", "Cargo.toml", '# a\n[package]\nname = "a"'),
    at("/p/a", "src/main.rs"),
    at("/p/b", "Cargo.toml", '[package]\nname = "b"'),
  ]);
  const found = groups.map((g) => `${g.dir}: ${g.tasks.map((t) => t.command).join(", ")}`).join("; ");
  const expected = "/p: npm run build, cargo build, cargo test; /p/a: cargo build, cargo test, cargo run; /p/b: cargo build, cargo test";
  if (found !== expected) throw new Error(found);
  if (groups[1].tasks[0].source.line !== 2) throw new Error("wrong line");
});

Deno.test("Composer scripts are tasks, without the ones Composer runs itself", () => {
  const content = '{"scripts": {"post-install-cmd": "x", "test": ["@lint", "phpunit"], "lint": "phpcs"}}';
  const [group] = findTasks("/p", [{ dir: "/p", name: "composer.json", content }]);
  const found = group.tasks.map((t) => `${t.command} (${t.detail})`).join(", ");
  if (found !== "composer run-script test (@lint && phpunit), composer run-script lint (phpcs)") throw new Error(found);
});
