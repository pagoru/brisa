import "../main";
import { showDatabase, showFiles, showSettings } from "../project";
import { setShared } from "../settings/store";
import { fileQueries } from "./ipc";
import { inProject } from "./mysql";
import { refresh } from "../database/store";
const w = window as any;
const until = async <T,>(get: () => T | undefined | null) => { for (let i = 0; i < 80; i++) { const found = get(); if (found) return found; await new Promise((r) => setTimeout(r, 50)); } };
const button = (inside: string, text: string) => [...document.querySelectorAll<HTMLElement>(inside)].find((b) => b.textContent!.trim().startsWith(text));
const TABS: Record<string, string> = { data: "Data", backups: "Backups", server: "Server", options: "Settings", test: "Test", migrations: "Migrations" };
/** Puts the cards of a scene in place. */
export async function scene(name: string) {
  const api = w.dock;
  document.querySelector<HTMLElement>(".settings-backdrop:not([hidden]) .close")?.click();
  for (const p of [...api.panels]) api.removePanel(p);
  inProject(name === "setup" || name === "empty" ? name : "shop");
  fileQueries();
  setShared("database.mysql.enabled", name !== "off");
  await refresh("/home/dev/my-shop");
  await new Promise((r) => setTimeout(r, 50));
  showDatabase(api);
  if (name === "settings") showSettings("database");
  if (name === "code") (await until(() => document.querySelector<HTMLElement>(".kd-below [data-code], .kd > .db-bar [data-code]")))?.click();
  const other = { stopped: "Staging", production: "Production", password: "Old blog" }[name];
  if (other) (await until(() => button(".dbs-list .row", other)))?.click();
  if (name === "setup") (await until(() => button(".my-offer button, .dbs-list .row", "")))?.click();
  if (TABS[name]) (await until(() => button(".kp-tabs [role=tab]", TABS[name])))?.click();
  if (name !== "files") return;
  showFiles(api);
  const tree = api.panels.find((p: any) => p.view.contentComponent === "files");
  tree.api.moveTo({ group: api.getPanel("database").group, position: "left" });
  tree.group.api.setSize({ width: 240 });
}
w.scene = scene;
const start = setInterval(() => { if (!w.dock) return; clearInterval(start); setTimeout(() => void scene(location.hash.slice(1) || "diagram"), 400); }, 50);
addEventListener("message", ({ data }) => data?.scene && void scene(data.scene));
