/** What Search Everywhere's Actions can do: what the title bar menus and card shortcuts do. */
import { ask, message } from "@tauri-apps/plugin-dialog";
import type { DockviewApi } from "dockview-react";
import { resetZoom, zoomIn, zoomOut } from "../editor/zoom";
import { baseName, defaultLayout, newTerminal, openEditor, shortPath, showFiles, showGit, showHistory, showHttp, showPreview, showSettings, showStats, showTasks } from "../project";
import type { Recent } from "../recent";
import { settingsFile } from "../settings/store";
import { closeTabs } from "../tabs";
import type { Task } from "../tasks";
import { isTemp } from "../temp";
import type { Action } from "./everywhere";
import { K } from "../keys";

export async function resetLayout(dock: DockviewApi) {
  const sure = await ask("Reset the cards? Open files close and running terminals stop.", {
    title: "Reset card layout",
    kind: "warning",
    okLabel: "Reset",
    cancelLabel: "Cancel",
  });
  if (!sure) return;
  dock.clear();
  defaultLayout(dock);
}

type Context = {
  root: string;
  dock: DockviewApi;
  /** Path of the editor in front, or empty. */
  file: string;
  hasConfig: boolean;
  tasks: { dir: string; tasks: Task[] }[];
  openProjects: string[];
  recent: Recent[];
  onSwitchProject: (root: string) => void;
  onOpenProject: () => void;
  onNewTemp: () => void;
  onNewProject: () => void;
  onSaveAs?: () => void;
  onFindInFiles: () => void;
  onSelectOpened: () => void;
};

export function actionList(c: Context): Action[] {
  const { dock, root } = c;
  const close = (which: "this" | "others" | "all") => () => {
    if (dock.activePanel) closeTabs(dock, dock.activePanel, which);
  };
  const projects = [...c.openProjects, ...c.recent.filter((p) => !p.missing).map((p) => p.path)];
  return [
    { label: "Find in Files", keys: K("⇧⌘F"), run: c.onFindInFiles },
    { label: "New Terminal", keys: K("⌥F12"), run: () => newTerminal(dock) },
    { label: "Show Project", keys: K("⌘1"), run: () => showFiles(dock) },
    { label: "Select Opened File", keys: K("⌥F1"), run: c.onSelectOpened },
    { label: "Show Tasks", keys: K("⌘2"), run: () => showTasks(dock) },
    { label: "Show Changes", keys: K("⌘9"), run: () => showGit(dock, "changes") },
    { label: "Show Log", keys: K("⇧⌘9"), run: () => showGit(dock, "log") },
    { label: "Commit…", keys: K("⌘K"), run: () => showGit(dock, "changes", true) },
    { label: "Branches and Log", run: () => showGit(dock, "log") },
    ...(c.file ? [{ label: `Git History: ${baseName(c.file)}`, run: () => showHistory(dock, c.file) }] : []),
    { label: "Show Web Preview", run: () => showPreview(dock) },
    { label: "Show Statistics", run: () => showStats(dock) },
    { label: "Show HTTP Responses", run: () => showHttp(dock) },
    { label: "Settings", keys: K("⌘,"), run: () => showSettings() },
    {
      label: "Open settings.json",
      run: () => void settingsFile().then((path) => openEditor(dock, path), (e) => message(String(e), { kind: "error" })),
    },
    ...(c.hasConfig ? [{ label: "Edit brisa.json", run: () => openEditor(dock, `${root}/brisa.json`) }] : []),
    ...c.tasks.flatMap(({ dir, tasks }) =>
      tasks.map((task) => ({
        label: `Run ${task.name}${dir === root ? "" : ` (${dir.slice(root.length + 1)})`}`,
        run: () => newTerminal(dock, task),
      })),
    ),
    { label: "Close Tab", keys: K("⌘W"), run: close("this") },
    { label: "Close Other Tabs", keys: K("⌥⌘W"), run: close("others") },
    { label: "Close All Tabs", keys: K("⇧⌘W"), run: close("all") },
    {
      label: "Maximize or Restore Card",
      keys: K("⇧⌘F12"),
      run: () => {
        if (dock.hasMaximizedGroup()) dock.exitMaximizedGroup();
        else if (dock.activePanel) dock.maximizeGroup(dock.activePanel);
      },
    },
    { label: "Bigger Editor Text", keys: K("⌘+"), run: zoomIn },
    { label: "Smaller Editor Text", keys: K("⌘-"), run: zoomOut },
    { label: "Normal Editor Text", keys: K("⌘0"), run: resetZoom },
    { label: "Reset Card Layout…", run: () => void resetLayout(dock) },
    { label: "Open Folder…", keys: K("⌘O"), run: c.onOpenProject },
    { label: "New Project…", run: c.onNewProject },
    { label: "New Temp Project", keys: K("⇧⌘N"), run: c.onNewTemp },
    ...(c.onSaveAs ? [{ label: "Save as Project…", run: c.onSaveAs }] : []),
    ...projects.filter((p) => p !== root).map((path) => ({
      label: `Switch to ${baseName(path)}${isTemp(path) ? " (temporary)" : ""}`,
      keys: isTemp(path) ? undefined : shortPath(path),
      run: () => c.onSwitchProject(path),
    })),
  ];
}
