// Stands in for the Rust side of Brisa, so its real client runs in a browser.
import cart from "./cart.ts.txt?raw";
try { localStorage.getItem("x"); localStorage.clear(); } catch {
  const m = new Map<string, string>();
  Object.defineProperty(window, "localStorage", { value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() } });
}
export const ROOT = "/home/dev/my-shop";
const files: Record<string, string> = {
  "apps/web/src/checkout/cart.ts": cart,
  "apps/web/src/checkout/money.ts": "export type Money = number;\n\nexport const round = (value: Money): Money => Math.round(value * 100) / 100;\n",
  "apps/web/src/checkout/types.ts": "import type { Money } from \"./money\";\n\nexport type Item = { sku: string; name: string; price: Money; quantity: number };\n",
  "apps/web/src/checkout/steps/Address.tsx": "export function Address() {\n  return <h2>Where should we send it?</h2>;\n}\n",
  "apps/web/src/checkout/steps/Payment.tsx": "export function Payment() {\n  return <h2>How do you want to pay?</h2>;\n}\n",
  "apps/web/src/checkout/steps/fields/Card.tsx": "export const Card = () => <input inputMode=\"numeric\" />;\n",
  "apps/web/src/checkout/steps/fields/Coupon.tsx": "export const Coupon = () => <input />;\n",
  "apps/web/src/checkout/checkout.css": ".checkout {\n  display: grid;\n}\n",
  "apps/web/src/home/Home.tsx": "export const Home = () => <h1>My shop</h1>;\n",
  "apps/web/src/main.tsx": "import { Home } from \"./home/Home\";\n\nexport default Home;\n",
  "apps/web/index.html": "<div id=\"root\"></div>\n",
  "apps/web/package.json": "{\n  \"name\": \"web\"\n}\n",
  "apps/api/src/orders.ts": "export const orders = [];\n",
  "apps/api/src/stock.ts": "export const stock = new Map<string, number>();\n",
  "apps/api/deno.json": "{}\n",
  "packages/ui/Button.tsx": "export const Button = () => <button />;\n",
  "packages/ui/Dialog.tsx": "export const Dialog = () => <dialog />;\n",
  "deno.json": "{\n  \"tasks\": {\n    \"dev\": \"deno run --watch --allow-net src/main.ts\",\n    \"test\": \"deno test\"\n  }\n}\n",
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
const relocate = (from: string, to: string) => { for (const k of Object.keys(files)) if (k === rel(from) || k.startsWith(rel(from) + "/")) { files[rel(to) + k.slice(rel(from).length)] = files[k]; delete files[k]; } };
(window as any).files = files; (window as any).emitFs = () => emit("fs-changed", ROOT);
const calls: Record<string, (a: any) => unknown> = {
  rename_path: ({ path, name }) => { const to = path.slice(0, path.lastIndexOf("/") + 1) + name; relocate(path, to); return to; },
  recovery_list: () => [], recovery_save: () => null, recovery_clear: () => null, temp_list: () => [], presence_set: () => null,
  initial_project: () => ROOT,
  settings_read: () => ({ user: { path: "/home/dev/.config/brisa/settings.json", text: null }, local: { path: "/home/dev/.config/brisa/settings.local.json", text: null } }),
  schemes_read: () => ({ path: "/home/dev/.config/brisa/schemes", files: [] }),
  read_dir: ({ path }) => { const l = list(path); if (!l.length) throw 'No such folder'; return l; },
  read_file: ({ path }) => { const t = files[rel(path)]; if (t === undefined) throw "Not found"; return t; },
  write_file: ({ path, content }) => { files[rel(path)] = content; setTimeout(() => emit("fs-changed", ROOT), 50); },
  list_files: () => Object.keys(files), archive_is_zip: () => false, git_status: () => ({ [`${ROOT}/apps/web/src/checkout/steps/Payment.tsx`]: "modified", [`${ROOT}/apps/api/src/stock.ts`]: "modified" }), git_branches: () => ({ current: "main", local: ["main"], remote: [] }),
  git_overview: () => ({ top: ROOT, branch: "main", head: "a1b2c3d", upstream: "origin/main", origin: null, ahead: 0, behind: 0, operation: null, progress: null, changes: Object.keys(files).filter((f) => files[f] !== head[f]).map((path) => ({ path, old: null, kind: "modified", staged: false, unstaged: true })) }),
  git_working_diff: ({ path }) => {
    const split = (t: string) => t.replace(/\n$/, "").split("\n");
    if (files[path] === head[path]) return { binary: false, truncated: false, hunks: [] };
    return { binary: false, truncated: false, hunks: [{ key: "1", old_start: 1, new_start: 1, lines: [...split(head[path]).map((l) => "-" + l), ...split(files[path]).map((l) => "+" + l)] }] };
  },
  git_refs: () => [], git_log: () => [], git_runs: () => [], find_manifests: () => [{ dir: ROOT, name: "deno.json", content: files["deno.json"] }], missing_folders: () => [], pty_jobs: () => ({}), pty_ports: () => ({}),
  toolchain_pins: () => "{}", toolchain_prepare: () => [], toolchain_suggest: () => [], compose_files: () => [], update_status: () => never, update_check: () => never,
  project_origins: ({ paths }) => paths.map(() => null), docker_containers: () => "", find_in_files: () => ({ matches: [], files: 0, more: false }), registry_search: () => [], language_programs: () => [], template_list: () => [],
  php_index: () => ({}), github_status: () => ({ installed: false, version: "", login: null }), problems_cache_clear: () => 0, lsp_start: () => never,
  types_start: ({ output }) => { (window as any).typesOut = output.id; },
  types_send: ({ line, background }) => { const { id, method, content = "" } = JSON.parse(line); const w = window as any; (w.asked ??= []).push(method);
    const at = content.indexOf("BUG");
    const result: any = { syntax: { diagnostics: [] }, diagnostics: { env: "deno", diagnostics: at < 0 ? [] : [{ from: at, to: at + 3, error: true, message: "Cannot find name 'BUG'." }] }, highlights: [], colors: [], deprecated: [],
      complete: [{ label: "subtotal", kind: "const", type: "number" }, { label: "shippingCost", kind: "function", params: "(shipping, due)", type: "number" }], specifiers: [] }[method as string] ?? null;
    setTimeout(() => callbacks[w.typesOut]?.({ index: (w.idx = (w.idx ?? -1) + 1), message: JSON.stringify({ id, result }) }), 30); },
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
