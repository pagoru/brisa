/** Reading the commands out of `package.json`, `deno.json`, `composer.json`, `Cargo.toml` and Python projects. */
import type { Manifest } from "./backend.ts";

export type Task = {
  name: string;
  detail: string;
  command: string;
  cwd: string;
  /** Where it is written: the file, with a 1-based line and 0-based column. */
  source: { path: string; line: number; column: number };
};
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

/** The position of the task's name, looking only after its `scripts` or `tasks` key. */
function locate(path: string, content: string, section: string, name: string) {
  const start = Math.max(0, content.search(new RegExp(`"${section}"\\s*:`)));
  const key = JSON.stringify(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = new RegExp(`${key}\\s*:`).exec(content.slice(start));
  const before = content.slice(0, found ? start + found.index : start).split("\n");
  return { path, line: before.length, column: before[before.length - 1].length };
}

/** What Cargo does with a package or a workspace. `run` needs a program, not just a library. */
function cargoTasks(dir: string, content: string, manifests: Manifest[]): Task[] {
  const lines = content.split("\n");
  const at = lines.findIndex((line) => /^\s*\[(package|workspace)\]/.test(line));
  if (at < 0) return [];
  const runs = /^\s*\[\[bin\]\]/m.test(content) || manifests.some((m) => m.dir === dir && m.name === "src/main.rs");
  const source = { path: `${dir}/Cargo.toml`, line: at + 1, column: lines[at].indexOf("[") };
  return ["build", "test", ...(runs ? ["run"] : [])].map((verb) => ({
    name: `cargo ${verb}`, detail: "", command: `cargo ${verb}`, cwd: dir, source,
  }));
}

/** The files that make a folder a Python project with something to run. */
const PYTHON = ["pyproject.toml", "main.py", "manage.py"];
const VENV = ".venv/bin/python";

/** uv or Poetry when their lock file says so, or else the virtual environment or the `python3` found. */
function pythonOf(dir: string, root: string, manifests: Manifest[]) {
  for (let at = dir; at.startsWith(root); at = at.slice(0, at.lastIndexOf("/"))) {
    const has = (name: string) => manifests.some((m) => m.dir === at && m.name === name);
    if (has("uv.lock")) return { python: "uv run python", run: (name: string) => `uv run ${name}` };
    if (has("poetry.lock")) return { python: "poetry run python", run: (name: string) => `poetry run ${name}` };
    if (has(VENV)) {
      const bin = at === dir ? ".venv/bin" : `${at}/.venv/bin`;
      return { python: quote(`${bin}/python`), run: (name: string) => quote(`${bin}/${name}`) };
    }
  }
  return { python: "python3", run: (name: string) => quote(name) };
}

/** The programs of `[project.scripts]` or `[tool.poetry.scripts]`, with the line of each. */
function pythonScripts(content: string) {
  let inside = false;
  return content.split("\n").flatMap((text, line) => {
    const table = /^\s*\[\s*([^\]]*?)\s*\]/.exec(text);
    if (table) inside = table[1] === "project.scripts" || table[1] === "tool.poetry.scripts";
    const found = inside && !table && /^\s*"?([\w.-]+)"?\s*=\s*"([^"]*)"/.exec(text);
    return found ? [{ name: found[1], target: found[2], line: line + 1 }] : [];
  });
}

function pythonTasks(dir: string, root: string, manifests: Manifest[]): Task[] {
  const here = (name: string) => manifests.find((m) => m.dir === dir && m.name === name);
  const { python, run } = pythonOf(dir, root, manifests);
  const task = (name: string, command: string, file: string, line = 1, detail = ""): Task =>
    ({ name, detail, command, cwd: dir, source: { path: `${dir}/${file}`, line, column: 0 } });
  const config = here("pyproject.toml")?.content ?? "";
  return [
    ...(here("main.py") ? [task("main.py", `${python} main.py`, "main.py")] : []),
    ...(here("manage.py") ? [task("runserver", `${python} manage.py runserver`, "manage.py")] : []),
    ...(/\bpytest\b/.test(config) ? [task("pytest", `${python} -m pytest`, "pyproject.toml")] : []),
    ...pythonScripts(config).map((it) => task(it.name, run(it.name), "pyproject.toml", it.line, it.target)),
  ];
}

export function findTasks(root: string, manifests: Manifest[]): Group[] {
  const groups = new Map<string, Task[]>();
  for (const dir of new Set(manifests.filter((m) => PYTHON.includes(m.name)).map((m) => m.dir))) {
    const tasks = pythonTasks(dir, root, manifests);
    if (tasks.length) groups.set(dir, tasks);
  }
  for (const { dir, name: file, content } of manifests) {
    // Python's files are not JSON and were read above.
    if (!content || !/\.(json|jsonc|toml)$/.test(file) || file === "pyproject.toml" || file.startsWith(".luarc") || file === "pyrightconfig.json") continue;
    if (file === "Cargo.toml") {
      const tasks = cargoTasks(dir, content, manifests);
      if (tasks.length) groups.set(dir, [...(groups.get(dir) ?? []), ...tasks]);
      continue;
    }
    const json = parse(content);
    if (file === "composer.json") {
      const tasks = Object.entries<any>(json.scripts ?? {})
        // Composer runs these by itself, at some point of an install or update.
        .filter(([name]) => !/^(pre|post)-|[\x00-\x1f\x7f]/.test(name))
        .map(([name, value]): Task => ({
          name: `composer ${name}`,
          detail: [value].flat().join(" && "),
          command: `composer run-script ${quote(name)}`,
          cwd: dir,
          source: locate(`${dir}/${file}`, content, "scripts", name),
        }));
      if (tasks.length) groups.set(dir, [...(groups.get(dir) ?? []), ...tasks]);
      continue;
    }
    const node = file === "package.json";
    const run = node ? runner(dir, root, manifests) : "deno";
    for (const [name, value] of Object.entries<any>((node ? json.scripts : json.tasks) ?? {})) {
      // A name with control characters would be typed into the shell as keystrokes.
      if (/[\x00-\x1f\x7f]/.test(name)) continue;
      const detail = typeof value === "string" ? value : value?.description ?? value?.command ?? "";
      const command = `${run} ${run === "deno" ? "task" : "run"} ${quote(name)}`;
      const source = locate(`${dir}/${file}`, content, node ? "scripts" : "tasks", name);
      const task = { name, detail, command, cwd: dir, source };
      const tasks = groups.get(dir) ?? [];
      // deno.json wins over a script of the same name, as in `deno task`.
      const at = tasks.findIndex((t) => t.name === name);
      if (at < 0) tasks.push(task);
      else if (!node) tasks[at] = task;
      groups.set(dir, tasks);
    }
  }
  return [...groups]
    .map(([dir, tasks]) => ({ dir, tasks }))
    .sort((a, b) => a.dir.localeCompare(b.dir));
}
