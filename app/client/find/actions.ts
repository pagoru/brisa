/** What Search Everywhere's Actions can do: what the title bar menus and card shortcuts do. */
import { newPlugin } from "../plugins/PluginsPage";
import { ask, message } from "../dialog";
import type { DockviewApi } from "dockview-react";
import { resetZoom, zoomIn, zoomOut } from "../editor/zoom";
import { baseName, defaultLayout, newTerminal, openEditor, shortPath, showAi, showBuckets, showChat, showDatabase, showDocker, showFiles, showGit, showHistory, showHttp, showIssues, showPage, showPreview, showSettings, showStats, showUsage, showRequests, showPluginApi, showPluginTools, showProblems, showEditor, showTasks, showTodos } from "../project";
import { previewEnabled } from "../preview/enabled";
import { isPage } from "../preview/pages";
import type { Recent } from "../recent";
import { plugins } from "../plugins/list";
import { isOn, turnOn } from "../plugins/store";
import { settingsFile } from "../settings/store";
import { closeTabs } from "../tabs";
import type { Task } from "../tasks";
import { isTemp } from "../temp";
import { reloadFromDisk } from "../reload";
import { isZip } from "../archive/zip";
import type { Action } from "./everywhere";
import { shortcut } from "../keymap";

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

/** What a plugin adds, while it is on. */
const of = (plugin: string, ...actions: Action[]) => (isOn(plugin) ? actions : []);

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
  onNewProject: () => void;
  onSaveAs?: () => void;
  onFindInFiles: () => void;
  onRecentFiles: () => void;
  onSelectOpened: () => void;
};

export function actionList(c: Context): Action[] {
  const { dock, root } = c;
  const close = (which: "this" | "others" | "all") => () => {
    if (dock.activePanel) closeTabs(dock, dock.activePanel, which);
  };
  const projects = [...c.openProjects, ...c.recent.filter((p) => !p.missing).map((p) => p.path)];
  return [
    { label: "Find in Files", keys: shortcut("FindInPath"), run: c.onFindInFiles },
    { label: "Recent Files", keys: shortcut("RecentFiles"), run: c.onRecentFiles },
    ...of("terminal", { label: "New Terminal", keys: shortcut("Brisa.NewTerminal"), run: () => newTerminal(dock) }),
    ...of("project", { label: "Show Project", keys: shortcut("ActivateProjectToolWindow"), run: () => showFiles(dock) }, { label: "Select Opened File", keys: shortcut("SelectIn"), run: c.onSelectOpened }),
    ...(isZip(root) ? [] : [{ label: `Reload from Disk: ${baseName(c.file || root)}`, run: () => void reloadFromDisk(root, dock, [c.file || root]) }]),
    ...of("tasks", { label: "Show Tasks", keys: shortcut("Brisa.ShowTasks"), run: () => showTasks(dock) }),
    ...of("changes", { label: "Show Changes", keys: shortcut("ActivateCommitToolWindow"), run: () => showGit(dock, "changes") }, { label: "Commit…", keys: shortcut("CheckinProject"), run: () => showGit(dock, "changes", true) }),
    ...of("log", { label: "Show Log", keys: shortcut("ActivateVersionControlToolWindow"), run: () => showGit(dock, "log") }, { label: "Branches and Log", run: () => showGit(dock, "log") },
      ...(c.file ? [{ label: `Git History: ${baseName(c.file)}`, run: () => showHistory(dock, c.file) }] : [])),
    ...of("preview", { label: "Show Web Preview", run: () => showPreview(dock) }),
    ...(isPage(c.file) && c.file.startsWith(`${root}/`) && previewEnabled(root)
      ? [{ label: `Open in Preview: ${baseName(c.file)}`, run: () => showPage(dock, c.file.slice(root.length + 1)) }]
      : []),
    ...of("chat", { label: "Show Chat", run: () => showChat(dock) }),
    ...of("todo", { label: "Show TODO", run: () => showTodos(dock) }),
    ...of("stats", { label: "Show Statistics", run: () => showStats(dock) }),
    ...of("usage", { label: "Show System Usage", run: () => showUsage(dock) }),
    ...of("s3", { label: "Show S3 Buckets", run: () => showBuckets(dock) }),
    ...of("editor", { label: "Show Editor", run: () => showEditor(dock) }),
    ...of("problems", { label: "Show Problems", run: () => showProblems(dock) }),
    ...of("http", { label: "Show HTTP Requests", run: () => showRequests(dock) }, { label: "Show HTTP Responses", run: () => showHttp(dock) }),
    ...of("docker", { label: "Show Docker", run: () => showDocker(dock) }),
    ...of("issues", { label: "Show Issues", run: () => showIssues(dock) }),
    ...of("database", { label: "Show Database", run: () => showDatabase(dock) }),
    ...of("ai", { label: "Show AI Completion", run: () => showAi(dock) }),
    ...of("plugin-tools", { label: "Show Plugin Tools", run: () => showPluginTools(dock) }, { label: "Show Plugin API", run: () => showPluginApi(dock) }),
    { label: "New Plugin…", run: newPlugin },
    { label: "Plugins", run: () => showSettings("plugins") },
    ...plugins.filter((it) => !isOn(it.id)).map((it) => ({ label: `Turn On ${it.name}`, run: () => turnOn(it.id) })),
    { label: "Settings", keys: shortcut("ShowSettings"), run: () => showSettings() },
    {
      label: "Open settings.json",
      run: () => void settingsFile().then((path) => openEditor(dock, path), (e) => message(String(e), { kind: "error" })),
    },
    ...(c.hasConfig ? [{ label: "Edit brisa.json", run: () => openEditor(dock, `${root}/brisa.json`) }] : []),
    ...(isOn("tasks") ? c.tasks : []).flatMap(({ dir, tasks }) =>
      tasks.map((task) => ({
        label: `Run ${task.name}${dir === root ? "" : ` (${dir.slice(root.length + 1)})`}`,
        run: () => newTerminal(dock, task),
      })),
    ),
    { label: "Close Tab", keys: shortcut("CloseContent"), run: close("this") },
    { label: "Close Other Tabs", keys: shortcut("CloseAllEditorsButActive"), run: close("others") },
    { label: "Close All Tabs", keys: shortcut("CloseAllEditors"), run: close("all") },
    {
      label: "Maximize or Restore Card",
      keys: shortcut("MaximizeToolWindow"),
      run: () => {
        if (dock.hasMaximizedGroup()) dock.exitMaximizedGroup();
        else if (dock.activePanel) dock.maximizeGroup(dock.activePanel);
      },
    },
    { label: "Bigger Editor Text", keys: shortcut("EditorIncreaseFontSize"), run: zoomIn },
    { label: "Smaller Editor Text", keys: shortcut("EditorDecreaseFontSize"), run: zoomOut },
    { label: "Normal Editor Text", keys: shortcut("EditorResetFontSize"), run: resetZoom },
    { label: "Reset Card Layout…", run: () => void resetLayout(dock) },
    { label: "Open Folder…", keys: shortcut("OpenFile"), run: c.onOpenProject },
    { label: "New Project…", keys: shortcut("Brisa.NewTempProject"), run: c.onNewProject },
    ...(c.onSaveAs ? [{ label: "Save as Project…", run: c.onSaveAs }] : []),
    ...projects.filter((p) => p !== root).map((path) => ({
      label: `Switch to ${baseName(path)}${isTemp(path) ? " (temporary)" : ""}`,
      keys: isTemp(path) ? undefined : shortPath(path),
      run: () => c.onSwitchProject(path),
    })),
  ];
}
