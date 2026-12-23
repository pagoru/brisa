import "../main";
import { showBuckets, showFiles, showSettings } from "../project";
import { setShared } from "../settings/store";
import { resetAdmin } from "./admin";
import { reset } from "./s3";
const w = window as any;
const until = async <T,>(get: () => T | undefined | null) => { for (let i = 0; i < 80; i++) { const found = get(); if (found) return found; await new Promise((r) => setTimeout(r, 50)); } };
const find = (inside: string, text: string) => [...document.querySelectorAll<HTMLElement>(inside)].find((b) => b.textContent!.trim().startsWith(text));
const click = async (inside: string, text: string) => (await until(() => find(inside, text)))?.click();
const file = (key: string) => until(() => document.querySelector<HTMLElement>(`[data-key="${key}"]`));
const panels = (part: object) => localStorage.setItem("brisa:s3-panels", JSON.stringify({ left: true, right: true, grid: false, ...part }));
/** Puts the cards of a scene in place. */
export async function scene(name: string) {
  const api = w.dock;
  document.querySelector<HTMLElement>(".settings-backdrop:not([hidden]) .close")?.click();
  document.querySelectorAll<HTMLElement>(".scrim").forEach((s) => s.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
  for (const p of [...api.panels]) api.removePanel(p);
  reset({ project: "project", setup: "project" }[name] ?? "");
  resetAdmin();
  setShared("s3.enabled", true);
  panels({ grid: name === "pictures" });
  await new Promise((r) => setTimeout(r, 60));
  showBuckets(api);
  if (name === "settings") return showSettings("s3");
  if (name === "setup") return click(".s3-offer", "Local");
  if (name === "project") return;
  const open = async (connection: string, bucket: string) => { await click(".dbs-list .row", connection); await click(".dbs-list .row", bucket); };
  const server = async (tab: string) => { await click(".dbs-list .row", "Server"); await click(".kp-tabs [role=tab]", tab); };
  if (name === "server") await server("Overview");
  if (name === "users") { await server("Users"); await click(".s3-table tr", "ana"); }
  if (name === "keys") { await server("Access Keys"); await click(".s3-table tr", "shop-website"); }
  if (name === "permissions") { await server("Permissions"); await click(".s3-table tr", "app-pictures"); }
  if (name === "requests") await server("Requests");
  if (name === "serverbuckets") { await server("Buckets"); await click(".s3-table tr", "shop-uploads"); }
  if (name === "serversettings") { await server("Settings"); await click(".s3-fold", "Compression"); }
  if (name === "give") { await server("Overview"); await click(".s3-recipes button", "Connect an app"); }
  if (name === "health") { await click(".dbs-list .row", "Files server"); await new Promise((r) => setTimeout(r, 350)); (await until(() => { const all = [...document.querySelectorAll<HTMLElement>(".dbs-list .row")].filter((r) => r.textContent!.startsWith("Server")); return all[1]; }))?.click(); }
  if (name === "list") (await file("shop.json"))?.click();
  if (name === "pictures" || name === "files") { (await file("products/"))?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); (await file("products/mugs/"))?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); (await file("products/mugs/mug-blue.png"))?.click(); }
  if (name === "text") (await file("shop.json"))?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  if (name === "share") { (await file("catalog-2026.pdf"))?.click(); await click(".s3-side button", "Share Link"); }
  if (name === "sync") { await click(".dbs-list .row", "shop-site"); await click(".kp-tabs [role=tab]", "Sync"); await new Promise((r) => setTimeout(r, 150)); await click(".kp-page button", "Compare"); }
  if (name === "bucket") await click(".kp-tabs [role=tab]", "Bucket");
  if (name === "production") await open("Shop", "my-shop-uploads");
  if (name === "signin") await click(".dbs-list .row", "Old blog");
  if (name !== "files") return;
  showFiles(api);
  const tree = api.panels.find((p: any) => p.view.contentComponent === "files");
  tree.api.moveTo({ group: api.getPanel("s3").group, position: "left" });
  tree.group.api.setSize({ width: 220 });
}
w.scene = scene;
const start = setInterval(() => { if (!w.dock) return; clearInterval(start); setTimeout(() => void scene(location.hash.slice(1) || "list"), 400); }, 50);
addEventListener("message", ({ data }) => data?.scene && void scene(data.scene));
