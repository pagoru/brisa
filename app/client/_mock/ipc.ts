// Stands in for the Rust side of Brisa, so its real client runs in a browser.
import cart from "./cart.ts.txt?raw";
import { calls as s3, start } from "./s3";
import { calls as admin, start as startAdmin, onEnv } from "./admin";
import { VERSION } from "../settings/migrations";
try { localStorage.getItem("x"); localStorage.clear(); } catch {
  const m = new Map<string, string>();
  Object.defineProperty(window, "localStorage", { value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() } });
}
export const ROOT = "/home/dev/my-shop";
const files: Record<string, string> = {
  "src/cart.ts": cart,
  "src/money.ts": "export type Money = number;\n\nexport const round = (value: Money): Money => Math.round(value * 100) / 100;\n",
  "src/stock.ts": "export async function stockOf(sku: string): Promise<number> {\n  const response = await fetch(`/api/stock/${sku}`);\n  return (await response.json()).left;\n}\n",
  "src/orders/orders.ts": "import type { Order } from \"../types\";\n\nexport const total = (orders: Order[]) => orders.reduce((sum, o) => sum + o.total, 0);\n",
  "src/orders/refunds.ts": "import type { Order } from \"../types\";\n\nexport const refund = (order: Order) => ({ ...order, total: 0 });\n",
  "src/orders/refunds.http": "### Refund an order\nPOST http://localhost:8000/v1/orders/1042/refund\nAuthorization: Bearer dev-7f3a\n\n### Refund status\nGET http://localhost:8000/v1/orders/1042\nAuthorization: Bearer dev-7f3a\n",
  "src/users/admin/roles.http": "### Who am I\nGET http://localhost:8000/v1/me\nAuthorization: Bearer dev-7f3a\n",
  "src/users/users.ts": "export type User = { name: string; email: string };\n",
  "src/users/admin/roles.ts": "export const roles = [\"admin\", \"clerk\"] as const;\n",
  "tests/cart.test.ts": "Deno.test(\"empty cart\", () => {});\n",
  "src/types.ts": "import type { Money } from \"./money\";\n\nexport type Item = { sku: string; name: string; price: Money; quantity: number };\nexport type Coupon = { code: string; kind: \"percent\" | \"amount\"; value: number; minimum: Money; expires: Date };\nexport type Address = { name: string; street: string; city: string; postalCode: string; country: string };\nexport type Shipping = { speed: \"standard\" | \"express\" | \"pickup\" };\nexport type Order = { id: string; total: Money };\n",
  ".env": "S3_ENDPOINT=http://localhost:9000\nS3_ACCESS_KEY_ID=local\nS3_SECRET_ACCESS_KEY=local-secret\n",
  "compose.yml": "services:\n  storage:\n    image: minio/minio\n    command: server /data --console-address :9001\n    environment:\n      MINIO_ROOT_USER: ${S3_ACCESS_KEY_ID}\n      MINIO_ROOT_PASSWORD: ${S3_SECRET_ACCESS_KEY}\n    ports: [\"9000:9000\", \"9001:9001\"]\n",
  "deno.json": "{\n  \"tasks\": {\n    \"dev\": \"deno run --watch --allow-net src/main.ts\",\n    \"test\": \"deno test\"\n  }\n}\n",
  ".gitignore": "node_modules/\ndist/\n",
  "README.md": "# My shop\n\nA small store.\n",
};
const head = { ...files };
const list = (dir: string) => {
  const rel = dir === ROOT ? "" : dir.slice(ROOT.length + 1) + "/";
  const seen = new Map<string, boolean>();
  for (const f of Object.keys(files)) if (f.startsWith(rel)) { const [a, ...r] = f.slice(rel.length).split("/"); seen.set(a, r.length > 0); }
  return [...seen].sort((a, b) => Number(b[1]) - Number(a[1]) || a[0].localeCompare(b[0])).map(([name, d]) => ({ name, path: `${dir}/${name}`, dir: d }));
};
const rel = (p: string) => p.slice(ROOT.length + 1);
let ids = 0;
const callbacks: Record<number, (x: unknown) => void> = {};
const on: Record<string, number[]> = {};
export const emit = (event: string, payload: unknown) => on[event]?.forEach((id) => callbacks[id]?.({ event, id, payload }));
/** Another program writes the file. */
export const disk = (path: string, edit: (text: string) => string) => { files[path] = edit(files[path]); emit("fs-changed", ROOT); };
const never = new Promise(() => {});
const opened = new Set<string>();
const db: Record<string, (a: any) => unknown> = {
  krv_databases: () => [], krv_find: () => null, krv_tables: () => [], db_connections: () => [], db_keychain: () => null, db_opened: () => [], db_schemas: () => [], db_queries: () => [],
  ...s3, ...admin,
};
const pickFile = (title: string, list: [string, string][]) => new Promise((resolve) => {
  const scrim = document.createElement("div");
  scrim.className = "scrim";
  scrim.innerHTML = `<div class="dialog" role="dialog" style="width:440px"><strong></strong><span class="hint">Stands in for your system's own dialog</span><div class="mock-files" style="display:flex;flex-direction:column;gap:6px">${list.map(([path, about]) => `<button data-path="${path}" style="display:flex;justify-content:space-between;width:100%"><span>${path}</span><span class="hint">${about}</span></button>`).join("")}</div></div>`;
  scrim.querySelector("strong")!.textContent = title;
  scrim.onclick = (e) => { const p = (e.target as Element).closest<HTMLElement>("[data-path]")?.dataset.path; if (p || e.target === scrim) { scrim.remove(); resolve(p ? p : null); } };
  document.body.append(scrim);
});
const calls: Record<string, (a: any) => unknown> = {
  ...db,
  initial_project: () => ROOT,
  settings_read: () => ({ user: { path: "/home/dev/.config/brisa/settings.json", text: `{
  "version": ${VERSION},
  "s3.enabled": true
}
` }, local: { path: "/home/dev/.config/brisa/settings.local.json", text: null } }),
  schemes_read: () => ({ path: "/home/dev/.config/brisa/schemes", files: [] }),
  todo_scan: () => [], recovery_list: () => [], recovery_save: () => null, recovery_clear: () => null,
  create_path: ({ folder, name }) => { const path = `${folder}/${name}`; if (files[rel(path)] !== undefined) throw `${name} already exists`; files[rel(path)] = ""; return path; },
  read_dir: ({ path }) => list(path),
  read_file: ({ path }) => { const t = files[rel(path)]; if (t === undefined) throw "Not found"; return t; },
  write_file: ({ path, content }) => { files[rel(path)] = content; setTimeout(() => emit("fs-changed", ROOT), 50); },
  list_files: () => Object.keys(files), archive_is_zip: () => false, git_status: () => ({}), git_branches: () => ({ current: "main", local: ["main"], remote: [] }),
  git_overview: () => ({ top: ROOT, branch: "main", head: "a1b2c3d", upstream: "origin/main", origin: null, ahead: 0, behind: 0, operation: null, progress: null, changes: Object.keys(files).filter((f) => files[f] !== head[f]).map((path) => ({ path, old: null, kind: head[path] === undefined ? "added" : "modified", staged: false, unstaged: true })) }),
  git_working_diff: ({ path }) => {
    const split = (t: string) => t.replace(/\n$/, "").split("\n");
    if (files[path] === head[path]) return { binary: false, truncated: false, hunks: [] };
    return { binary: false, truncated: false, hunks: [{ key: "1", old_start: 1, new_start: 1, lines: [...split(head[path] ?? "").filter(Boolean).map((l) => "-" + l), ...split(files[path]).map((l) => "+" + l)] }] };
  },
  git_refs: () => [], git_log: () => [], git_runs: () => [], find_manifests: () => [{ dir: ROOT, name: "deno.json", content: files["deno.json"] }], missing_folders: () => [], pty_jobs: () => ({}), pty_ports: () => ({}),
  toolchain_pins: () => "{}", toolchain_prepare: () => [], toolchain_suggest: () => [], compose_files: () => [], update_status: () => never, update_check: () => never,
  project_origins: ({ paths }) => paths.map(() => null), docker_containers: () => "", find_in_files: () => ({ matches: [], files: 0, more: false }), registry_search: () => [], language_programs: ({ language }) => language === "typescript" ? [{ name: "deno", path: "/home/dev/.cache/brisa/deno/2.9.6/deno", version: "deno 2.9.6", error: null, container: null }] : [], template_list: () => [],
  php_index: () => ({}), github_status: () => ({ installed: false, version: "", login: null }), problems_cache_clear: () => 0, lsp_start: () => never,
  types_start: ({ output }) => { (window as any).typesOut = output.id; },
  types_send: ({ line, background }) => { const { id, method, content = "" } = JSON.parse(line); const w = window as any; (w.asked ??= []).push(method);
    const at = content.indexOf("BUG");
    const result: any = { syntax: { diagnostics: [] }, diagnostics: { env: "deno", diagnostics: at < 0 ? [] : [{ from: at, to: at + 3, error: true, message: "Cannot find name 'BUG'." }] }, highlights: [], colors: [], deprecated: [],
      complete: [{ label: "subtotal", kind: "const", type: "number" }, { label: "shippingCost", kind: "function", params: "(shipping, due)", type: "number" }], specifiers: [] }[method as string] ?? null;
    setTimeout(() => callbacks[w.typesOut]?.({ index: (w.idx = (w.idx ?? -1) + 1), message: JSON.stringify({ id, result }) }), 30); },
  // Stands in for the system's own file dialog.
  "plugin:dialog|open": async ({ options }) => { const all = options.directory ? /Download/.test(options.title) ? [["~/Downloads", "Folder"], ["~/Desktop", "Folder"]] : [["dist", "The built site"], ["~/Pictures/spring", "6 pictures"]] : [["~/Pictures/spring/mug-mint.png", "212 kB"], ["~/Pictures/spring/mug-sand.png", "198 kB"], ["~/Videos/launch.mp4", "86 MB"]]; const p = await pickFile(options.title, all as [string, string][]); return p && options.multiple ? [p] : p; },
  "plugin:clipboard-manager|write_text": async ({ text }) => { (window as any).clip = text; await navigator.clipboard.writeText(text).catch(() => {}); },
  "plugin:dialog|save": ({ options }) => pickFile(options.title, [[`~/Documents/${options.defaultPath}`, "New file"]]),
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

// Files dropped on the page arrive as Tauri tells of them.
const seen = (e: DragEvent, kind: string, more = {}) => { e.preventDefault(); const dpr = devicePixelRatio || 1; emit(`tauri://drag-${kind}`, { position: { x: e.clientX * dpr, y: e.clientY * dpr }, ...more }); };
addEventListener("dragenter", (e) => seen(e, "enter", { paths: [] }));
addEventListener("dragover", (e) => seen(e, "over"));
addEventListener("dragleave", (e) => { if (!e.relatedTarget) emit("tauri://drag-leave", null); });
addEventListener("drop", (e) => { const dropped = [...(e.dataTransfer?.files ?? [])]; seen(e, "drop", { paths: dropped.map((f) => (((window as any).dropped ??= {})[`/dropped/${f.name}`] = f, `/dropped/${f.name}`)) }); });
start(emit);
startAdmin(emit);
onEnv((text) => (files[".env"] = `${files[".env"].trimEnd()}\n${text}\n`));
