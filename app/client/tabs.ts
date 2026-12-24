/** The tab menu: a file's history and path, running a workflow, and closing several tabs at once. */
import { isOn } from "./plugins/store";
import type { DockviewApi, GetTabContextMenuItemsParams, IDockviewPanel } from "dockview-react";
import { isArchive } from "./archive/tree";
import { pathItems } from "./copyPath";
import { imageType } from "./images";
import { isHttpFile } from "./http/parse";
import { isMarkdown } from "./markdown/render";
import { baseName, closeCards, showHistory } from "./project";
import { canRerun, canStop, isWorkflow, latestRun, projectRuns, rerunWorkflow, runWorkflow, stopWorkflow } from "./workflows";
import { shortcut } from "./keymap";
import { panelOfCard } from "./plugins/host/cards";
import { pluginItems } from "./plugins/host/menus";
import { TabMenuItem } from "./TabMenuItem";
import { isZip } from "./archive/zip";

type Which = "this" | "others" | "left" | "right" | "all";

function pick(panel: IDockviewPanel, which: Which) {
  const all = [...panel.group.panels];
  const at = all.indexOf(panel);
  if (which === "this") return [panel];
  if (which === "left") return all.slice(0, at);
  if (which === "right") return all.slice(at + 1);
  return which === "all" ? all : all.filter((p) => p !== panel);
}

export function closeTabs(api: DockviewApi, panel: IDockviewPanel, which: Which) {
  // The tab that stays comes to the front first.
  if (which !== "all" && which !== "this") panel.api.setActive();
  closeCards(api, pick(panel, which));
}

function workflowItems(api: GetTabContextMenuItemsParams["api"], root: string, file: string) {
  const latest = latestRun(projectRuns(root), baseName(file));
  return [
    { label: "Run Workflow", action: () => void runWorkflow(api, root, file) },
    {
      label: "Rerun Workflow",
      disabled: !latest || !canRerun(root, latest),
      action: () => latest && void rerunWorkflow(root, latest.card),
    },
    { label: "Stop Workflow", disabled: !latest || !canStop(latest), action: () => latest && void stopWorkflow(root, latest.card) },
  ];
}

export const tabMenu = (root: string) => ({ panel, api }: GetTabContextMenuItemsParams) => {
  const item = (label: string, which: Which, hint?: string) => {
    const it = { label, disabled: pick(panel, which).length === 0, action: () => closeTabs(api, panel, which) };
    // Dockview draws a label alone, so an item with a key is drawn here.
    return hint ? { ...it, component: TabMenuItem, componentProps: { ...it, hint } } : it;
  };
  const file: string | undefined = panel.view.contentComponent === "editor" ? panel.params?.path : undefined;
  const history = file && !isZip(root) && isOn("log") ? [{ label: "Show History", action: () => showHistory(api, file) }] : [];
  // Only a text file has a second pane to show: images, archives and `.http` files are not editors.
  const shown = file && !isMarkdown(file) && !isHttpFile(file) && !isArchive(file) && !isZip(file) && (!imageType(file) || imageType(file) === "image/svg+xml");
  const split = shown
    ? [{
        label: panel.params?.split ? "Unsplit" : "Split",
        action: () => panel.api.updateParameters({ split: !panel.params?.split, splitCursor: undefined }),
      }]
    : [];
  const workflow = file && isWorkflow(root, file) ? workflowItems(api, root, file) : [];
  const paths = file ? pathItems(root, file).map(({ label, run }) => ({ label, action: run })) : [];
  const added = pluginItems(root, "tab", file ? (file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file) : panelOfCard(panel))
    .map((it) => (it === "separator" ? it : { label: it.label, disabled: it.disabled, action: it.run ?? (() => {}) }));
  const extra = [...workflow, ...history, ...paths];
  return [
    item("Close", "this", shortcut("CloseContent")),
    item("Close Other Tabs", "others", shortcut("CloseAllEditorsButActive")),
    item("Close All Tabs", "all", shortcut("CloseAllEditors")),
    "separator" as const,
    item("Close Tabs to the Left", "left"),
    item("Close Tabs to the Right", "right"),
    ...(split.length ? ["separator" as const, ...split] : []),
    ...(extra.length ? ["separator" as const, ...extra] : []),
    ...added,
  ];
};
