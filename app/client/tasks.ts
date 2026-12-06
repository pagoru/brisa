/** The commands a project offers: `package.json` scripts and `deno.json` tasks. */
import { useEffect, useState } from "react";
import { findManifests, type Manifest } from "./backend";

export type Task = { name: string; detail: string; command: string; cwd: string };
export type Group = { dir: string; tasks: Task[] };

/** JSON with comments and trailing commas. Strings are matched first, so their content stays. */
function parse(text: string): any {
  const string = /("(?:\\.|[^"\\])*")/.source;
  const clean = text
    .replace(new RegExp(`${string}|//.*|/\\*[\\s\\S]*?\\*/`, "g"), (_, kept) => kept ?? "")
    .replace(new RegExp(`${string}|,(?=\\s*[}\\]])`, "g"), (_, kept) => kept ?? "");
  try {
    return JSON.parse(clean);
  } catch {
    return {};
  }
}

const quote = (name: string) => /^[\w:.@/-]+$/.test(name) ? name : `'${name.replaceAll("'", `'\\''`)}'`;

const LOCKS: Record<string, string> = {
  "pnpm-lock.yaml": "pnpm",
  "yarn.lock": "yarn",
  "bun.lock": "bun",
  "bun.lockb": "bun",
  "package-lock.json": "npm",
  "deno.lock": "deno",
};

/** The nearest `packageManager` field or lock file, looking from the folder up to the project. */
function runner(dir: string, root: string, manifests: Manifest[]) {
  for (let at = dir; at.startsWith(root); at = at.slice(0, at.lastIndexOf("/"))) {
    const here = manifests.filter((m) => m.dir === at);
    const declared = parse(here.find((m) => m.name === "package.json")?.content ?? "{}").packageManager;
    if (typeof declared === "string") return /^(npm|pnpm|yarn|bun|deno)\b/.exec(declared)?.[1] ?? "npm";
    const lock = Object.keys(LOCKS).find((name) => here.some((m) => m.name === name));
    if (lock) return LOCKS[lock];
    if (here.some((m) => m.name.startsWith("deno.json"))) return "deno";
  }
  return "npm";
}

export function findTasks(root: string, manifests: Manifest[]): Group[] {
  const groups = new Map<string, Task[]>();
  for (const { dir, name: file, content } of manifests) {
    if (!content) continue;
    const json = parse(content);
    const node = file === "package.json";
    const run = node ? runner(dir, root, manifests) : "deno";
    for (const [name, value] of Object.entries<any>((node ? json.scripts : json.tasks) ?? {})) {
      // A name with control characters would be typed into the shell as keystrokes.
      if (/[\x00-\x1f\x7f]/.test(name)) continue;
      const detail = typeof value === "string" ? value : value?.description ?? value?.command ?? "";
      const command = `${run} ${run === "deno" ? "task" : "run"} ${quote(name)}`;
      const tasks = groups.get(dir) ?? [];
      // deno.json wins over a script of the same name, as in `deno task`.
      const at = tasks.findIndex((t) => t.name === name);
      if (at < 0) tasks.push({ name, detail, command, cwd: dir });
      else if (!node) tasks[at] = { name, detail, command, cwd: dir };
      groups.set(dir, tasks);
    }
  }
  return [...groups]
    .map(([dir, tasks]) => ({ dir, tasks }))
    .sort((a, b) => a.dir.localeCompare(b.dir));
}

/** The project's tasks, kept up to date. `undefined` while loading. */
export function useTasks(root: string) {
  const [groups, setGroups] = useState<Group[]>();

  useEffect(() => {
    const load = () => findManifests(root).then((found) => setGroups(findTasks(root, found ?? [])), () => setGroups([]));
    load();
    window.addEventListener("brisa:fs", load);
    return () => window.removeEventListener("brisa:fs", load);
  }, [root]);

  return groups;
}
