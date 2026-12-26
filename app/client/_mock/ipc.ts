// Stands in for the Rust side of Brisa, so its real client runs in a browser.
try { localStorage.getItem("x"); localStorage.clear(); } catch {
  const m = new Map<string, string>();
  Object.defineProperty(window, "localStorage", { value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() } });
}
export const ROOT = "/home/dev/my-shop";
const START: Record<string, string> = {
  "api/deno.json": `{
  "tasks": {
    "dev": "deno run -A --watch src/server.ts"
  },
  "imports": {
    "@std/path": "jsr:@std/path@^1.1.6"
  }
}
`,
  "api/src/backup.ts": `import { walk } from "@std/fs";
import { join } from "@std/path";

/** The files of a folder that go into the backup. */
export async function filesOf(dir: string): Promise<string[]> {
  const found: string[] = [];
  for await (const entry of walk(dir, { includeDirs: false })) {
    found.push(join(dir, entry.name));
  }
  return found;
}
`,
  "api/src/server.ts": `import { Hono } from "hono";
import { filesOf } from "./backup.ts";

const app = new Hono();

app.get("/files", async (c) => c.json(await filesOf("data")));

Deno.serve(app.fetch);
`,
  "web/package.json": `{
  "name": "web",
  "type": "module",
  "scripts": {
    "dev": "node src/server.ts"
  },
  "dependencies": {
    "zod": "^4.6.7"
  },
  "devDependencies": {
    "typescript": "^6.0.0"
  }
}
`,
  "web/src/server.ts": `import express from "express";

const app = express();

app.get("/", (_request, response) => {
  response.send("Hello");
});

app.listen(3000);
`,
  "web/src/dates.ts": `import { format } from "date-fnss";

export const day = (date: Date) => format(date, "yyyy-MM-dd");
`,
  "web/src/user.ts": `import { z } from "zod";

export const User = z.object({
  name: z.string(),
  age: z.number().min(18),
});
`,
  "README.md": "# My shop\n",
};
const files: Record<string, string> = { ...START };
/** What each side has on disk, beside its config. */
const installed = new Set(["@std/path"]);
const sideOf = (path: string) => (path.startsWith("web/") ? "web" : "api");
const configOf = (path: string) => (sideOf(path) === "web" ? "web/package.json" : "api/deno.json");
export const reset = () => { for (const [path, text] of Object.entries(START)) files[path] = text; installed.clear(); installed.add("@std/path"); emit("fs-changed", ROOT); };

/** Real answers of jsr.io and registry.npmjs.org, read on 2026-12-26. */
const npm = (id: string, version: string, weekly: number, updated: string, description: string, repo: string) => ({ source: "npm", id, version, weekly, updated, description, repo, key: id, link: `https://www.npmjs.com/package/${id}` });
const EXACT: Record<string, any[]> = {
  "@std/fs": [{ source: "std", id: "@std/fs", version: "1.0.24", updated: "2026-05-26", description: "Helpers for working with the filesystem.", repo: "denoland/std", exports: ["walk"], signature: "walk(\n  root: string | URL,\n  options?: WalkOptions,\n): AsyncIterableIterator<WalkEntry>", key: "@std/fs", link: "https://jsr.io/@std/fs" }],
  hono: [npm("hono", "5.0.6", 127522360, "2026-12-26", "Web framework built on Web Standards", "honojs/hono"), { source: "jsr", id: "@hono/hono", version: "5.0.6", updated: "2026-12-26", description: "Web framework built on Web Standards", repo: "honojs/hono", exports: ["Hono"], key: "hono", link: "https://jsr.io/@hono/hono" }],
  express: [{ ...npm("express", "5.3.0", 204669197, "2026-10-09", "Fast, unopinionated, minimalist web framework", "expressjs/express"), types: { id: "@types/express", value: "^5.0.6" } }],
  zod: [npm("zod", "4.6.7", 469969634, "2026-10-12", "TypeScript-first schema declaration and validation library with static type inference", "colinhacks/zod")],
};
const SIMILAR: Record<string, any[]> = {
  "@std/fs": [{ source: "jsr", id: "@cross/fs", version: "0.1.14", updated: "", description: "", repo: "", key: "@cross/fs", link: "https://jsr.io/@cross/fs" }, npm("fs-extra", "11.4.1", 317538964, "2026-09-22", "fs-extra contains methods that aren't included in the vanilla Node.js fs package.", "jprichardson/node-fs-extra"), npm("graceful-fs", "4.2.12", 313913750, "2026-11-12", "A drop-in replacement for fs, making various improvements.", "isaacs/node-graceful-fs")],
  hono: [npm("@hono/node-server", "2.2.0", 114843746, "2026-12-24", "Node.js Adapter for Hono", ""), npm("hono-openapi", "1.7.0", 4013636, "2026-12-21", "OpenAPI schema generator for Hono", ""), npm("hono-rate-limiter", "0.5.5", 1192827, "2026-12-20", "Rate limit middleware for Hono.", "")],
  express: [npm("express-session", "1.19.0", 5744045, "2026-01-22", "Simple session middleware for Express", "expressjs/session"), npm("swagger-ui-express", "5.0.1", 5425156, "2024-05-31", "Swagger UI Express", "scottie1984/swagger-ui-express")],
  "date-fnss": [npm("date-fns", "4.4.0", 120584161, "2026-05-29", "Modern JavaScript date utility library", "date-fns/date-fns"), npm("date-fns-tz", "3.2.0", 13998740, "2024-09-30", "Time zone support for date-fns v3 with the Intl API", "marnusw/date-fns-tz"), npm("@date-fns/tz", "1.5.0", 44674266, "2026-05-21", "date-fns timezone utils", "date-fns/date-fns")],
};
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const lookup = async ({ file, specifier, wide }: any) => {
  await pause(700);
  const node = sideOf(rel(file)) === "web", config = configOf(rel(file));
  const value = (h: any) => ({ ...h, value: node ? `^${h.version}` : `${h.source === "npm" ? "npm" : "jsr"}:${h.id}@^${h.version}` });
  const section = JSON.parse(files[config])[node ? "dependencies" : "imports"];
  const exact = (EXACT[specifier] ?? []).map(value);
  return { config, kind: node ? "node" : "deno", listed: specifier in section, run: node ? "npm install in web/" : "", exact, similar: wide || !exact.length ? (SIMILAR[specifier] ?? []).map(value) : [] };
};
const add = async ({ file, hit }: any) => {
  const node = sideOf(rel(file)) === "web", config = configOf(rel(file)), json = JSON.parse(files[config]);
  const put = (section: string, key: string, value: string) => { json[section] = Object.fromEntries(Object.entries({ ...json[section], [key]: value }).sort(([a], [b]) => a.localeCompare(b))); };
  put(node ? "dependencies" : "imports", hit.key, hit.value);
  if (node && hit.types) put("devDependencies", hit.types.id, hit.types.value);
  files[config] = JSON.stringify(json, null, 2) + "\n";
  emit("fs-changed", ROOT);
  await pause(node ? 1600 : 900);
  installed.add(hit.key);
};
/** Stands in for the TypeScript service: the error of each import that is not installed. */
const missing = (content: string) => [...content.matchAll(/from ("([^".][^"]*)")/g)].filter((m) => !installed.has(m[2])).map((m) => { const from = m.index! + 5; return { from, to: from + m[1].length, error: true, code: 2307, message: `Cannot find module '${m[2]}' or its corresponding type declarations.` }; });
const head = { ...files };
const list = (dir: string) => {
  const rel = dir === ROOT ? "" : dir.slice(ROOT.length + 1) + "/";
  const seen = new Map<string, boolean>();
  for (const f of Object.keys(files)) if (f.startsWith(rel)) { const [a, ...r] = f.slice(rel.length).split("/"); seen.set(a, r.length > 0); }
  return [...seen].sort((a, b) => Number(b[1]) - Number(a[1]) || a[0].localeCompare(b[0])).map(([name, d]) => ({ name, path: `${dir}/${name}`, dir: d }));
};
function rel(p: string) { return p.slice(ROOT.length + 1); }
let ids = 0;
const callbacks: Record<number, (x: unknown) => void> = {};
const on: Record<string, number[]> = {};
export const emit = (event: string, payload: unknown) => on[event]?.forEach((id) => callbacks[id]?.({ event, id, payload }));
/** Another program writes the file. */
export const disk = (path: string, edit: (text: string) => string) => { files[path] = edit(files[path]); emit("fs-changed", ROOT); };
const never = new Promise(() => {});
const calls: Record<string, (a: any) => unknown> = {
  initial_project: () => ROOT,
  print_widths: ({ paths }) => paths.map(() => null),   recovery_list: () => [], plugins_read: () => ({ path: "/home/dev/.config/brisa/plugins", installed_path: "/home/dev/.local/share/brisa/plugins", mine: [], installed: [] }), chat_view: () => never, plugin_files: () => [], plugin_folder: () => [],
  settings_read: () => ({ user: { path: "/home/dev/.config/brisa/settings.json", text: '{ "plugins.chosen": "web" }' }, local: { path: "/home/dev/.config/brisa/settings.local.json", text: null } }),
  schemes_read: () => ({ path: "/home/dev/.config/brisa/schemes", files: [] }),
  read_dir: ({ path }) => list(path),
  read_file: ({ path }) => { const t = files[rel(path)]; if (t === undefined) throw "Not found"; return t; },
  write_file: ({ path, content }) => { files[rel(path)] = content; setTimeout(() => emit("fs-changed", ROOT), 50); },
  list_files: () => Object.keys(files), archive_is_zip: () => false, git_status: () => ({}), git_branches: () => ({ current: "main", local: ["main"], remote: [] }),
  git_overview: () => ({ top: ROOT, branch: "main", head: "a1b2c3d", upstream: "origin/main", origin: null, ahead: 0, behind: 0, operation: null, progress: null, changes: Object.keys(files).filter((f) => files[f] !== head[f]).map((path) => ({ path, old: null, kind: "modified", staged: false, unstaged: true })) }),
  git_working_diff: ({ path }) => {
    const split = (t: string) => t.replace(/\n$/, "").split("\n");
    if (files[path] === head[path]) return { binary: false, truncated: false, hunks: [] };
    return { binary: false, truncated: false, hunks: [{ key: "1", old_start: 1, new_start: 1, lines: [...split(head[path]).map((l) => "-" + l), ...split(files[path]).map((l) => "+" + l)] }] };
  },
  git_refs: () => [], git_log: () => [], git_runs: () => [], find_manifests: () => [{ dir: `${ROOT}/api`, name: "deno.json", content: files["api/deno.json"] }], missing_folders: () => [], pty_jobs: () => ({}), pty_ports: () => ({}),
  toolchain_pins: () => "{}", toolchain_prepare: () => [], toolchain_suggest: () => [], compose_files: () => [], update_status: () => never, update_check: () => never,
  project_origins: ({ paths }) => paths.map(() => null), docker_containers: () => "", find_in_files: () => ({ matches: [], files: 0, more: false }), registry_search: () => [], language_programs: () => [], template_list: () => [],
  php_index: () => ({}), github_status: () => ({ installed: false, version: "", login: null }), problems_cache_clear: () => 0, lsp_start: () => never,
  types_start: ({ output }) => { (window as any).typesOut = output.id; },
  types_send: ({ line }) => { const { id, method, content = "" } = JSON.parse(line); const w = window as any;
    const result: any = { syntax: { diagnostics: [] }, diagnostics: { env: "deno", diagnostics: missing(content) }, highlights: [], colors: [], deprecated: [], complete: [], importPaths: { ending: "ts", rows: [], folders: [] } }[method as string] ?? null;
    setTimeout(() => callbacks[w.typesOut]?.({ index: (w.idx = (w.idx ?? -1) + 1), message: JSON.stringify({ id, result }) }), 30); },
  registry_lookup: lookup, registry_add: add, git_ignored_in: () => [], registry_config: ({ file }) => ({ path: configOf(rel(file)), kind: sideOf(rel(file)) === "web" ? "node" : "deno", known: [] }),
  "plugin:event|listen": ({ event, handler }) => ((on[event] ??= []).push(handler), handler),
  "plugin:window|is_maximized": () => false, "plugin:window|is_fullscreen": () => false,
  pty_spawn: ({ output }) => { setTimeout(() => callbacks[output.id]?.({ index: 0, message: new TextEncoder().encode("\x1b[32m~/my-shop\x1b[0m \x1b[34mmain\x1b[0m $ ").buffer }), 200); },
  load_workspace: () => localStorage.getItem("mock.layout") ?? (window as any).LAYOUT ?? null,
  save_workspace: ({ json }) => { (window as any).saved = json; },
};
(window as any).unknown = new Set();
(window as any).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
(window as any).__TAURI_INTERNALS__ = {
  metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
  transformCallback: (f: any) => ((callbacks[++ids] = f), ids),
  unregisterCallback: (id: number) => void delete callbacks[id],
  convertFileSrc: (p: string) => p,
  invoke: async (cmd: string, args: any) => { if (calls[cmd]) return calls[cmd](args ?? {}); (window as any).unknown.add(cmd); return null; },
};
