// Stands in for the Rust side of Brisa, so its real client runs in a browser.
import cart from "./cart.ts.txt?raw";
import { calls as my, connected, connections, queriesDir, start, theProject } from "./mysql";
import { disk as folder } from "./sqlite";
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
  "deno.json": "{\n  \"tasks\": {\n    \"dev\": \"deno run --watch --allow-net src/main.ts\",\n    \"test\": \"deno test\"\n  }\n}\n",
  ".gitignore": "node_modules/\ndist/\n",
  "README.md": "# My shop\n\nA small store.\n",
};
let soon = 0;
folder.write = (path, text) => { if (files[path] === text) return; files[path] = text; changedSoon(); }; folder.has = (path) => files[path] !== undefined || Object.keys(files).some((f) => f.startsWith(`${path}/`)); folder.remove = (path) => { delete files[path]; changedSoon(); };
function changedSoon() { clearTimeout(soon); soon = window.setTimeout(() => emit("fs-changed", ROOT), 50); }
const head = { ...files };
void start().then(() => (fileQueries(), Object.assign(head, files)));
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
/** The queries of the project, and those of each connection. */
const queries: Record<string, Record<string, string>> = { "mysql:shop": {
  "Best customers": `-- The people who spent most, from the orders that were sent.
SELECT u.name, u.email, COUNT(*) AS orders, SUM(o.total) AS spent
FROM orders o
JOIN users u ON u.id = o.user_id
WHERE o.status = 'sent'
GROUP BY u.id
ORDER BY spent DESC;
`,
  "Orders of a user": `-- Type a value for :user above, such as 3.
SELECT id, status, total, coupon_code, created_at
FROM orders
WHERE user_id = :user
ORDER BY id DESC;

-- What they bought.
SELECT p.name, SUM(i.quantity) AS bought
FROM orders o
JOIN order_items i ON i.order_id = o.id
JOIN products p ON p.sku = i.sku
WHERE o.user_id = :user
GROUP BY p.sku;
`,
  "Orders per day": `-- The last sixty days, day by day.
SELECT DATE_FORMAT(created_at, '%b %d') AS day, COUNT(*) AS orders, SUM(total) AS total
FROM orders
WHERE created_at > NOW() - INTERVAL 60 DAY
GROUP BY day
ORDER BY MIN(created_at);
`,
  "Send paid orders": `-- Marks every paid order as sent.
UPDATE orders
SET status = 'sent'
WHERE status = 'paid';
`,
} };
const mine = (id: string) => id === "mysql" || id.startsWith("mysql:/");
const of = (id: string) => (queries[mine(id) ? `mysql:${theProject()}` : id] ??= {});
let filed: string[] = [];
/** The queries are files of the project. */
export function fileQueries() {
  const all = Object.entries(of("mysql")).map(([name, text]) => [`${queriesDir()}/${name}.sql`, text]);
  for (const path of filed) if (!all.some(([p]) => p === path)) folder.remove(path);
  for (const [path, text] of all) folder.write(path, text);
  filed = all.map(([p]) => p);
}
const kept = <T,>(id: string, value: T) => (mine(id) && fileQueries(), value);
const OLD: Record<string, [string, number][]> = { customers: [["Ana Ruiz", 12], ["Bo Larsen", 4], ["Chloe Martin", 9]], invoices: [["2024-118", 61.5], ["2024-119", 19]], stock: [["mug-blue", 40], ["tote", 31]] };
/** The rows that each grid shows, to copy them. */
const showing: Record<string, { table: string; names: string[]; numbers: boolean[]; rows: any[][] }> = {};
const db: Record<string, (a: any) => unknown> = {
  ...my,
  mysql_rows: async (a) => { const x: any = await my.mysql_rows(a); const names = Object.keys(x.rows[0]?.values ?? {}); showing[`mysql:${a.id}`] = { table: a.page.table, names, numbers: names.map(() => false), rows: x.rows.map((r: any) => names.map((n) => r.values[n])) }; return x; },
  mysql_run: async (a) => { const x: any = await my.mysql_run(a); if (x.rows) showing[`mysql:${a.id}:query`] = { table: "table", names: x.rows.columns.map((c: any) => c.name), numbers: x.rows.columns.map((c: any) => c.number), rows: x.rows.rows }; return x; },
  mysql_setup: async (a) => { const x = await my.mysql_setup(a); fileQueries(); return x; },
  mysql_paths: async (a) => { const answer = await my.mysql_paths(a); fileQueries(); return answer; },
  krv_databases: () => [], krv_find: () => null, krv_tables: () => [],
  db_connections: () => connections(), db_keychain: () => null, db_opened: () => [...opened],
  db_save: ({ connection }) => (connected(connection), null),
  db_remove: () => null,
  db_test: async () => { await new Promise((r) => setTimeout(r, 500)); return null; },
  db_open: () => null,
  db_close: ({ id }) => void opened.delete(id), db_forget: () => null, db_cancel: () => null,
  db_schemas: () => [{ name: "shop", system: false }], db_objects: () => Object.entries(OLD).map(([name, rows]) => ({ name, view: false, rows: rows.length, comment: "" })), db_names: () => Object.keys(OLD).map((n) => [n, ["id", "name", "amount"]]),
  db_page: ({ page }) => ({ columns: ["id", "name", "amount"].map((name, i) => ({ name, number: i !== 1, editable: false })), rows: (OLD[page.table] ?? []).map(([a, b], i) => [String(i + 1), a, String(b)]), keys: [], more: false, affected: null, took: 3, fixed: "The mock's MySQL rows can only be read." }),
  db_table: () => ({ columns: ["id", "name", "amount"].map((name, i) => ({ name, type: i === 1 ? "varchar(120)" : "int", nullable: false, default: null, key: !i, extra: "", comment: "" })), indexes: [], foreign_keys: [], create: "" }),
  db_queries: ({ id }) => kept(id, Object.keys(of(id)).map((name) => ({ schema: mine(id) ? "" : "shop", name }))),
  db_query_create: ({ id, name, text }) => { let n = name, i = 2; while (n in of(id)) n = `${name} ${i++}`; of(id)[n] = text; return kept(id, n); },
  db_query_read: ({ id, name }) => of(id)[name] ?? "", db_query_write: ({ id, name, text }) => { if (name in of(id)) of(id)[name] = text; kept(id, 0); },
  db_query_rename: (a) => { const o = of(a.id); const t = o[a.name]; delete o[a.name]; o[a.new] = t; return kept(a.id, a.new); }, db_query_remove: ({ id, name }) => { delete of(id)[name]; kept(id, 0); },
  db_query: () => { throw { kind: "message", message: "The mock's MySQL runs no queries." }; },
  db_export: ({ key, rows, columns, format }) => {
    const { table, names, numbers, rows: all } = showing[key], used = names.map((_, i) => i).filter((i) => !columns.length || columns.some((c: number[]) => c.includes(i)));
    const text = (v: any) => (v !== null && typeof v === "object" ? v.text : v), plain = (v: any, i: number) => (v === null ? null : numbers[i] || /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v);
    const lines: any[][] = rows.map((r: number) => used.map((i) => text(all[r][i]))), head = used.map((i) => names[i]);
    if (/json/i.test(format)) return JSON.stringify(lines.map((l) => Object.fromEntries(head.map((n, i) => [n, plain(l[i], used[i])]))), null, 2);
    if (format === "sql") return `INSERT INTO ${table} (${head.join(", ")}) VALUES\n${lines.map((l) => `  (${l.map((v) => (v === null ? "NULL" : `'${String(v).replaceAll("'", "''")}'`)).join(", ")})`).join(",\n")};\n`;
    const by = format === "csv" ? "," : "\t";
    return [head, ...lines].map((l) => l.map((v) => (v === null ? "" : format === "csv" && /[",\n]/.test(v) ? `"${String(v).replaceAll('"', '""')}"` : v)).join(by)).join("\n");
  },
};
const pickFile = (title: string, list: [string, string][]) => new Promise((resolve) => {
  const scrim = document.createElement("div");
  scrim.className = "scrim";
  scrim.innerHTML = `<div class="dialog" role="dialog" style="width:440px"><strong></strong><span class="hint">Stands in for your system's own dialog</span><div class="mock-files" style="display:flex;flex-direction:column;gap:6px">${list.map(([path, about]) => `<button data-path="${path}" style="display:flex;justify-content:space-between;width:100%"><span>${path}</span><span class="hint">${about}</span></button>`).join("")}</div></div>`;
  scrim.querySelector("strong")!.textContent = title;
  scrim.onclick = (e) => { const p = (e.target as Element).closest<HTMLElement>("[data-path]")?.dataset.path; if (p || e.target === scrim) { scrim.remove(); resolve(p ? (/^~/.test(p) ? p : `${ROOT}/${p}`) : null); } };
  document.body.append(scrim);
});
const calls: Record<string, (a: any) => unknown> = {
  ...db,
  initial_project: () => ROOT,
  settings_read: () => ({ user: { path: "/home/dev/.config/brisa/settings.json", text: `{
  "version": ${VERSION},
  "database.mysql.enabled": true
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
  "plugin:dialog|open": ({ options }) => pickFile(options.title, options.directory ? [["db/migrations", "In the project"], ["sql", "In the project"], ["~/other", "Outside of it"]] : /project/.test(options.title) ? [["db/mod.ts", "In the project"], ["src/db.ts", "In the project"]] : [["~/Downloads/shop.sql.gz", "3.1 kB"], ["~/Downloads/blog.sql", "12 kB"]]),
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
