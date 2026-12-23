import "../main";
import { ROOT } from "./ipc";
import { openEditor, showFiles, showSettings, showTasks, showUsage } from "../project";
import { findTasks } from "../findTasks";
import { runTask } from "../runs";
import { setShared } from "../settings/store";
import { reread } from "../usage/store";
import { state } from "./usage";
const w = window as any, wait = (n: number) => new Promise((r) => setTimeout(r, n));
/** Puts the cards of a scene in place. */
export async function scene(name: string) {
  const api = w.dock;
  document.querySelector<HTMLElement>(".settings-backdrop:not([hidden]) .close")?.click();
  document.querySelector("[data-peek]")?.removeAttribute("data-peek");
  for (const p of [...api.panels]) api.removePanel(p);
  Object.assign(state, { mode: name === "full" || name === "nogpu" ? name : "normal" });
  setShared("usage.header", name === "nohdr" ? false : undefined);
  setShared("usage.enabled", undefined);
  reread();
  await wait(50);
  {
    openEditor(api, `${ROOT}/src/cart.ts`);
    showFiles(api); showTasks(api);
    const groups = findTasks(ROOT, await w.__TAURI_INTERNALS__.invoke("find_manifests"));
    const task = (dir: string, name: string) => groups.find((g) => g.dir === ROOT + dir)!.tasks.find((t) => t.name === name)!;
    runTask(api, task("", "dev")); runTask(api, task("/admin", "dev"));
    await wait(100);
  }
  if (name === "card" || name === "nogpu") {
    api.panels.find((p: any) => p.view.contentComponent === "editor").api.setActive();
    showUsage(api);
  }
  if (name === "wide") {
    showUsage(api);
    for (const p of [...api.panels]) if (p.id !== "usage") api.removePanel(p);
    await wait(200);
    api.getPanel("empty")?.api.close();
    showUsage(api);
  }
  if (name === "beside") {
    showUsage(api);
    api.getPanel("usage").api.moveTo({ group: api.panels.find((p: any) => p.view.contentComponent === "editor").group, position: "right" });
    api.getPanel("usage").group.api.setSize({ width: 380 });
  }
  if (name === "settings") showSettings("usage");
  // The rail's panel stays open until the pointer moves over the window.
  if (name === "rail" || name === "full") {
    document.querySelector('[data-rail="usage"]')?.setAttribute("data-peek", "");
    const off = () => (document.querySelector("[data-peek]")?.removeAttribute("data-peek"), removeEventListener("pointerdown", off));
    addEventListener("pointerdown", off);
  }
}
w.scene = scene;
const start = setInterval(() => { if (!w.dock) return; clearInterval(start); setTimeout(() => void scene(location.hash.slice(1) || "header"), 400); }, 50);
addEventListener("message", ({ data }) => data?.scene && void scene(data.scene));
