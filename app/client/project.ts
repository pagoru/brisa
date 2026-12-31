/** The open project, shared with every card, plus the card placement rules. */
import { terminalTitle } from "./rename";
import { UI_FONT_SIZE } from "./settings/schema";
import { setting } from "./settings/store";
import { createContext, useContext } from "react";
import type { AddPanelOptions, DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";
import type { Task } from "./tasks";
import { openOutside, openPreviewWindow } from "./backend";
import { message } from "./dialog";
import { relativePath } from "./copyPath";
import { STASH } from "./views/layout";
import { mayClose, openZips } from "./archive/zip";
import { allowed, cardsOff, isOn } from "./plugins/store";

/** Line from 1, column from 0. `length` selects that many characters. */
export type Position = { line: number; column: number; length?: number };

export type Project = {
  root: string;
  /** `preview` opens it in the preview tab, which the next preview replaces. */
  openFile: (path: string, goto?: Position, preview?: boolean) => void;
  /** Folders expanded in the file tree, saved with the layout. */
  expanded: Set<string>;
  persist: () => void;
  /** Starts a task and shows its console. One that already runs is only shown. */
  runTask: (task: Pick<Task, "name" | "command" | "cwd">) => void;
  /** Brings up a task's console. */
  showRun: (id: string) => void;
  /** Brings up the HTTP card, leaving the keyboard in the editor. */
  showResponses: () => void;
  /** Shows a local address in the Web Preview card. */
  openPreview: (url: string) => void;
  /** Which types a file is checked with: deno, web or universal. */
  setEnvironment: (path: string, env: string) => void;
};

export const ProjectContext = createContext<Project>(null!);
export const useProject = () => useContext(ProjectContext);

export const baseName = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

/** `/Users/me/code` as `~/code`. */
export const shortPath = (path: string) => path.replace(/^\/(Users|home)\/[^/]+/, "~");

/**
 * A file as the header shows it: from the project folder, or from the home folder when it is outside.
 * With a folder filter (relative to the project), a file inside it starts at that folder's name.
 */
export const shownPath = (root: string, path: string, filter = "") => {
  const relative = relativePath(root, path);
  if (relative === undefined) return shortPath(path);
  return filter && relative.startsWith(`${filter}/`) ? relative.slice(filter.lastIndexOf("/") + 1) : relative;
};

/** The cards of the other views wait in this floating group, mounted and out of sight. */
const inStash = (g: DockviewGroupPanel) => g.id.startsWith(STASH) || g.api.location.type === "floating";
export const stashed = (p: IDockviewPanel) => inStash(p.group);

/** The card in front, never one that waits in the stash: it is out of sight and out of reach. */
export const activeCard = (api: DockviewApi) => (api.activePanel && !stashed(api.activePanel) ? api.activePanel : undefined);

/** Gives the focus back to a card in sight when the stash has it, as after the last tab of a group closes. */
export function leaveStash(api: DockviewApi) {
  if (!api.activePanel || !stashed(api.activePanel)) return;
  const next = api.groups.find((g) => !inStash(g) && g.activePanel)?.activePanel;
  next?.api.setActive();
}

/** The group in sight that a card with no place of its own goes to. None while the view is empty. */
const shownGroup = (api: DockviewApi) => (api.activeGroup && !inStash(api.activeGroup) ? api.activeGroup : api.groups.find((g) => !inStash(g)));

/**
 * Adds a card to the shown view. Use it in place of `api.addPanel`, which puts a card with no `position` in
 * the active group: in an empty view that is one of the stash, so the card would open out of sight.
 */
export function addCard(api: DockviewApi, card: AddPanelOptions) {
  const group = card.position ? undefined : shownGroup(api);
  const position = card.position ?? (group ? { referenceGroup: group } : { direction: "right" as const });
  return api.addPanel({ ...card, position } as AddPanelOptions);
}

/** A card that waits in the stash comes to the shown view: there is one Preview, and the last to ask has it. */
export function bring(api: DockviewApi, panel: IDockviewPanel) {
  if (!stashed(panel)) return;
  panel.api.moveTo({ group: shownGroup(api) ?? api.addGroup({ direction: "right" }) });
}

/** The open cards of a kind in the shown view. */
export const byComponent = (api: DockviewApi, name: string) => api.panels.filter((p) => p.view.contentComponent === name && !stashed(p));

/** True while a whole layout is loaded: its many layout events are skipped, and handled once after. */
export const loading = { on: false };

/** Hides the stash group. Its cards stay laid out, so terminals keep their size and previews their page. */
export function hideStash(api: DockviewApi) {
  // Cards that left the stash show again.
  api.panels.filter((p) => !stashed(p) && p.view.content.element.dataset.stashed).forEach((p) => {
    const content = p.view.content.element;
    delete content.dataset.stashed;
    content.style.visibility = "";
    content.style.pointerEvents = "";
    content.inert = false;
    const layer = content.closest<HTMLElement>(".dv-render-overlay");
    layer?.classList.remove("parked");
    // An editor behind another tab stays out of layout (see showNow.ts), or each switch lays all of them out.
    if (p.view.contentComponent === "editor" && p.api.isVisible) layer?.style.removeProperty("display");
  });
  for (const group of api.groups.filter(inStash)) hideGroup(group);
}

function hideGroup(group: DockviewGroupPanel) {
  const box = group.element.closest<HTMLElement>(".dv-resize-container");
  if (box) {
    // Only written when different: every write is a DOM mutation, and layout events call this again.
    if (box.style.visibility !== "hidden") box.style.visibility = "hidden";
    if (box.style.pointerEvents !== "none") box.style.pointerEvents = "none";
    if (!box.inert) box.inert = true;
    // Dockview shows an active tab's close button with its own "visibility: visible", which beats the box's hidden.
    if (box.dataset.stash !== "1") box.dataset.stash = "1";
  }
  // Card content is drawn in a layer outside the group, so it is hidden itself (as minimize does).
  group.panels.forEach((p) => {
    const content = p.view.content.element;
    if (content.dataset.stashed !== "1") content.dataset.stashed = "1";
    if (content.style.visibility !== "hidden") content.style.visibility = "hidden";
    if (content.style.pointerEvents !== "none") content.style.pointerEvents = "none";
    if (!content.inert) content.inert = true;
    // The layer is marked directly: a ":has()" rule for it restyles the whole page on every change in WebKit.
    const layer = content.closest<HTMLElement>(".dv-render-overlay");
    if (layer && !layer.classList.contains("parked")) layer.classList.add("parked");
    // A parked editor stays out of layout (see showNow.ts).
    if (layer && p.view.contentComponent === "editor" && layer.style.display !== "none") layer.style.display = "none";
  });
}

/** The file card that was selected last, so files open there even after a tree or terminal took the focus. */
let lastEditor: IDockviewPanel | undefined;
export function noteEditor(panel?: IDockviewPanel) {
  if (panel && ["editor", "empty"].includes(panel.view.contentComponent ?? "") && !stashed(panel)) lastEditor = panel;
}

const FILES = ["editor", "empty", "history"];
const isFile = (p: IDockviewPanel) => FILES.includes(p.view.contentComponent ?? "");

/** The group the last file closed in, by its id and the cards left there: both outlive a view switch and a restart. */
export type FilesHome = { group: string; cards: string[] };
const homes = new WeakMap<DockviewApi, FilesHome>();
export const filesHome = (api: DockviewApi) => homes.get(api);
export const setFilesHome = (api: DockviewApi, home?: FilesHome) => void (home && homes.set(api, home));

/** That group, while it still holds one of those cards: the next file opens there. */
function homeGroup(api: DockviewApi) {
  const home = homes.get(api);
  return home && api.groups.find((g) => g.id === home.group && !inStash(g) && g.panels.some((p) => home.cards.includes(p.id)));
}

/** Where the files are, open or not, for a card that goes next to them. */
export function besideFiles(api: DockviewApi, direction: "below" | "right") {
  const editor = api.panels.find((p) => ["editor", "empty"].includes(p.view.contentComponent) && !stashed(p));
  if (editor) return { referencePanel: editor, direction };
  const group = homeGroup(api);
  return group && { referenceGroup: group, direction };
}

/** Where a new editor goes: in the last selected editor card, else an open one, else where the last file closed, else the first card like it, else above the terminal, else beside the tree. Problems, like Project, never takes it unless a file was there. */
export function editorPosition(api: DockviewApi) {
  const active = activeCard(api);
  const last = lastEditor && api.panels.includes(lastEditor) && !stashed(lastEditor) ? lastEditor : undefined;
  const isEditor = (p?: IDockviewPanel) => !!p && !stashed(p) && ["editor", "empty", "changes", "log", "history", "stats", "usage", "s3", "docker", "issues", "ai", "dbtable", "dbquery"].includes(p?.view.contentComponent ?? "");
  const open = isEditor(active) ? active : last ?? api.panels.find((p) => isFile(p) && !stashed(p));
  if (open) return { referencePanel: open, direction: "within" as const };
  const home = homeGroup(api);
  if (home) return { referenceGroup: home, direction: "within" as const };
  const editor = api.panels.find(isEditor);
  if (editor) return { referencePanel: editor, direction: "within" as const };
  const terminal = byComponent(api, "terminal")[0];
  if (terminal) return { referencePanel: terminal, direction: "above" as const };
  const files = byComponent(api, "files")[0];
  if (files) return { referencePanel: files, direction: "right" as const };
  // Tables, when the card they come from is all there is.
  const database = byComponent(api, "database")[0];
  if (database) return { referencePanel: database, direction: "right" as const };
  const requests = byComponent(api, "requests")[0];
  if (requests) return { referencePanel: requests, direction: "right" as const };
}

/** Where a card opened from the rail goes: as a tab in the selected card, else `fallback`. */
function atSelection<T>(api: DockviewApi, fallback: T) {
  const active = activeCard(api);
  return active ? { referencePanel: active, direction: "within" as const } : fallback;
}

/** Makes a preview tab stay. True when it was one. */
export function pin(panel?: IDockviewPanel) {
  // Not `api.getParameters()`, which only has what was last updated.
  if (!panel?.params?.preview) return false;
  panel.api.updateParameters({ preview: false });
  return true;
}

/** The file of the editor in front, or empty; `asked` is when Select Opened File was last used. */
export const OpenFile = createContext({ path: "", asked: 0, select: () => {} });

/** Whether the Project card lists what git ignores, in this project. */
export const IgnoredFiles = createContext({ shown: true, toggle: () => {} });

/** Files that open in a panel of a plugin instead. */
let elsewhere: (api: DockviewApi, path: string) => boolean = () => false;
export const opensWith = (open: typeof elsewhere) => void (elsewhere = open);

export function openEditor(api: DockviewApi, path: string, goto?: Position, preview = false) {
  if (!goto && elsewhere(api, path)) return;
  if (!allowed("editor", () => openEditor(api, path, goto, preview))) return;
  const existing = api.getPanel(path);
  if (existing) {
    bring(api, existing);
    existing.api.setActive();
    if (!preview) pin(existing);
    if (goto) existing.api.updateParameters({ goto });
    return;
  }
  // A new preview takes the place of the last one.
  const replaced = preview ? byComponent(api, "editor").find((p) => p.params?.preview) : undefined;
  const position = replaced
    ? { referencePanel: replaced, direction: "within" as const, index: replaced.group.panels.indexOf(replaced) }
    : editorPosition(api);
  addCard(api, { id: path, component: "editor", title: baseName(path), params: { path, goto, preview }, position });
  replaced?.api.close();
  byComponent(api, "empty").forEach((p) => p.api.close());
}

/** Commands waiting for their terminal. Not saved with the layout, so reopening a project runs nothing. */
const pending = new Map<string, string>();

export function takeCommand(id: string) {
  const command = pending.get(id);
  pending.delete(id);
  return command;
}

/** `newTerminal`, for a button or a key: asks first when terminals are turned off. */
export function openTerminal(api: DockviewApi, task?: Pick<Task, "name" | "command" | "cwd">) {
  if (allowed("terminal", () => openTerminal(api, task))) newTerminal(api, task);
}

export function newTerminal(api: DockviewApi, task?: Pick<Task, "name" | "command" | "cwd">) {
  const terminal = byComponent(api, "terminal")[0];
  const id = `terminal-${crypto.randomUUID()}`;
  if (task?.command) pending.set(id, task.command);
  addCard(api, {
    id,
    component: "terminal",
    title: task?.name ?? "Terminal",
    params: { cwd: task?.cwd, ...(task && !task.command && { plain: true }) },
    position: terminal
      ? { referencePanel: terminal, direction: "within" }
      : besideFiles(api, "below"),
    initialHeight: 260,
  });
  return id;
}

/** The folder of a file, with the separators of its system. */
export function folderOf(path: string) {
  const windows = /^([a-z]:|\\\\)/i.test(path);
  const folder = path.slice(0, Math.max(path.lastIndexOf("/"), windows ? path.lastIndexOf("\\") : -1));
  // The top of a disk keeps its separator.
  return !folder || /^[a-z]:$/i.test(folder) ? path.slice(0, folder.length + 1) : folder;
}

/** A new terminal in a folder of the project. */
export const terminalIn = (api: DockviewApi, root: string, folder: string) =>
  newTerminal(api, folder === root ? undefined : { name: terminalTitle(folder), command: "", cwd: folder });

/** A task's terminal would come back as a bare shell under the task's name, so it is not restored. */
export function closeTaskTerminals(api: DockviewApi) {
  // One that was only opened in a folder starts there again.
  byComponent(api, "terminal").filter((p) => p.params?.cwd && !p.params.plain).forEach((p) => p.api.close());
}

/** A new card has room for as much text at any `appearance.fontSize`. */
const scaled = (size: number) => Math.round((size * setting("appearance.fontSize")) / UI_FONT_SIZE);

/** Shows the Project card, and gives its tree the keys. */
export function showFiles(api: DockviewApi) {
  if (!allowed("project", () => showFiles(api))) return;
  const files = api.getPanel("files");
  if (!files) return addFiles(api, { asked: Date.now() });
  bring(api, files);
  files.api.setActive();
  files.api.updateParameters({ asked: Date.now() });
}

function addFiles(api: DockviewApi, params = {}) {
  addCard(api, { id: "files", component: "files", title: "Project", params, position: { direction: "left" }, initialWidth: scaled(260) });
}

/** The empty editor: where files open from. It is what a view shows when its last file is closed. */
export function showEditor(api: DockviewApi) {
  if (!allowed("editor", () => showEditor(api))) return;
  const empty = byComponent(api, "empty")[0];
  if (empty) return empty.api.setActive();
  addCard(api, { id: "empty", component: "empty", title: "Editor", position: editorPosition(api) });
}

/**
 * After a file closes: with no editor left in sight, the empty one takes its place, so no group is left bare.
 * A group that still has other cards shows one of them instead, and is remembered for the next file.
 */
export function keepEditor(api: DockviewApi, group?: DockviewGroupPanel) {
  if (api.panels.some((p) => isFile(p) && !stashed(p))) return;
  if (group && api.groups.includes(group) && !inStash(group) && group.panels.length) {
    homes.set(api, { group: group.id, cards: group.panels.map((p) => p.id) });
    return;
  }
  if (api.getPanel("empty") || !isOn("editor")) return;
  showEditor(api);
}

/**
 * Closes cards. When that would empty the last group with files, the empty editor takes its place first, in
 * the same group, so the group keeps its size. With files in another group, the emptied one just closes.
 */
export function closeCards(api: DockviewApi, panels: IDockviewPanel[]) {
  // A zip with unsaved changes asks first.
  const zips = panels.filter((p) => openZips.has(p.id));
  if (!zips.length) return closeNow(api, panels);
  void (async () => {
    for (const zip of zips) if (!(await mayClose(zip.id))) return;
    const left = panels.filter((p) => api.getPanel(p.id) === p);
    if (left.length) closeNow(api, left);
  })();
}

type Part = { type: "leaf"; data: { id: string } } | { type: "branch"; data: Part[] };
const groupIds = (part: Part): string[] => (part.type === "leaf" ? [part.data.id] : part.data.flatMap(groupIds));

/**
 * Dockview shares a split out evenly when one of its groups goes, which would widen a narrow Project card.
 * This gives the room to the files beside it, else to its neighbor. The result puts the other sizes back.
 */
function keepSizes(api: DockviewApi, gone: DockviewGroupPanel) {
  const { root, orientation } = api.toJSON().grid as unknown as { root: Part; orientation: string };
  const find = (part: Part, across: boolean): { parts: Part[]; across: boolean } | undefined => {
    if (part.type === "leaf") return;
    if (part.data.some((p) => p.type === "leaf" && p.data.id === gone.id)) return { parts: part.data, across };
    for (const child of part.data) {
      const found = find(child, !across);
      if (found) return found;
    }
  };
  const split = find(root, orientation === "HORIZONTAL");
  if (!split) return () => {};
  const groupsOf = (part: Part) => groupIds(part).flatMap((id) => api.groups.find((g) => g.id === id) ?? []);
  const at = split.parts.findIndex((p) => p.type === "leaf" && p.data.id === gone.id);
  const rest = split.parts.filter((_, i) => i !== at);
  const grows = rest.find((part) => groupsOf(part).some((g) => g.panels.some(isFile))) ?? rest[Math.max(at - 1, 0)];
  const sizes = rest.filter((part) => part !== grows).flatMap((part) => {
    // Any group of a part sizes the whole part along the split.
    const [group] = groupsOf(part);
    return group ? [{ group, size: split.across ? { width: group.api.width } : { height: group.api.height } }] : [];
  });
  return () => sizes.forEach(({ group, size }) => api.groups.includes(group) && group.api.setSize(size));
}

/** `closeCards` without asking, as when the files are gone from the disk. */
export function closeNow(api: DockviewApi, panels: IDockviewPanel[]) {
  const files = ["editor", "history"];
  const emptied = [...new Set(panels.map((p) => p.group))].find((group) => !inStash(group)
    && group.panels.every((p) => panels.includes(p)) && group.panels.some((p) => files.includes(p.view.contentComponent ?? "")));
  const others = api.panels.some((p) => isFile(p) && !stashed(p) && !panels.includes(p));
  if (emptied && !others && isOn("editor") && !api.getPanel("empty")) {
    addCard(api, { id: "empty", component: "empty", title: "Editor", position: { referenceGroup: emptied }, inactive: true });
  }
  const restore = emptied && others ? keepSizes(api, emptied) : undefined;
  panels.forEach((p) => p.api.close());
  restore?.();
}

export function showTasks(api: DockviewApi) {
  if (!allowed("tasks", () => showTasks(api))) return;
  const tasks = api.getPanel("tasks");
  if (tasks) return bring(api, tasks), tasks.api.setActive();
  const files = byComponent(api, "files")[0];
  addCard(api, {
    id: "tasks",
    component: "tasks",
    title: "Tasks",
    position: atSelection(api, files ? { referencePanel: files, direction: "below" as const } : { direction: "left" as const }),
    initialHeight: scaled(240),
    initialWidth: scaled(260),
  });
}

/** Tells the Database card which database to show. */
export const SHOW_DATABASE = "brisa:show-database";
export const SETTINGS = "brisa:open-settings";

/** Opens the settings dialog, on `page` when given (such as "project"). */
export function showSettings(page?: string) {
  window.dispatchEvent(new CustomEvent(SETTINGS, { detail: { page, asked: Date.now() } }));
}

/** Opens the Changes card, or the Log card; `focus` also puts the cursor in the commit message. */
export function showGit(api: DockviewApi, view: "changes" | "log" = "changes", focus?: boolean) {
  if (!allowed(view, () => showGit(api, view, focus))) return;
  const params = focus ? { focus: Date.now() } : {};
  const open = api.getPanel(view);
  if (open) {
    bring(api, open);
    open.api.updateParameters(params);
    return open.api.setActive();
  }
  addCard(api, { id: view, component: view, title: view === "log" ? "Log" : "Changes", params, position: atSelection(api, editorPosition(api)) });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

export function showProblems(api: DockviewApi) {
  if (!allowed("problems", () => showProblems(api))) return;
  const open = api.getPanel("problems");
  if (open) return bring(api, open), open.api.setActive();
  addCard(api, { id: "problems", component: "problems", title: "Problems", position: atSelection(api, editorPosition(api)) });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

export function showTodos(api: DockviewApi) {
  if (!allowed("todo", () => showTodos(api))) return;
  const open = api.getPanel("todo");
  if (open) return bring(api, open), open.api.setActive();
  addCard(api, { id: "todo", component: "todo", title: "TODO", position: atSelection(api, editorPosition(api)) });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

export function showStats(api: DockviewApi) {
  if (!allowed("stats", () => showStats(api))) return;
  const open = api.getPanel("stats");
  if (open) return bring(api, open), open.api.setActive();
  addCard(api, { id: "stats", component: "stats", title: "Statistics", position: atSelection(api, editorPosition(api)) });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

export function showUsage(api: DockviewApi) {
  if (!allowed("usage", () => showUsage(api))) return;
  const open = api.getPanel("usage");
  if (open) return bring(api, open), open.api.setActive();
  addCard(api, { id: "usage", component: "usage", title: "System Usage", position: atSelection(api, editorPosition(api)) });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

/** The panel for writing plugins, at one of them. */
export function showPluginTools(api: DockviewApi, id?: string) {
  if (!allowed("plugin-tools", () => showPluginTools(api, id))) return;
  const params = id ? { id, asked: Date.now() } : {};
  const open = api.getPanel("plugin-tools");
  if (open) return bring(api, open), open.api.updateParameters(params), open.api.setActive();
  addCard(api, { id: "plugin-tools", component: "plugin-tools", title: "Plugin Tools", params, position: besideFiles(api, "right"), initialWidth: 420 });
}

/** Everything that plugins can do, to look up and to run. */
export function showPluginApi(api: DockviewApi, id?: string) {
  if (!allowed("plugin-tools", () => showPluginApi(api, id))) return;
  const params = id ? { id, asked: Date.now() } : {};
  const open = api.getPanel("plugin-api");
  if (open) return bring(api, open), open.api.updateParameters(params), open.api.setActive();
  addCard(api, { id: "plugin-api", component: "plugin-api", title: "Plugin API", params, position: atSelection(api, editorPosition(api)) });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

export function showBuckets(api: DockviewApi) {
  if (!allowed("s3", () => showBuckets(api))) return;
  const open = api.getPanel("s3");
  if (open) return bring(api, open), open.api.setActive();
  addCard(api, { id: "s3", component: "s3", title: "S3 Buckets", position: atSelection(api, editorPosition(api)) });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

export function showDocker(api: DockviewApi) {
  if (!allowed("docker", () => showDocker(api))) return;
  const open = api.getPanel("docker");
  if (open) return bring(api, open), open.api.setActive();
  addCard(api, { id: "docker", component: "docker", title: "Docker", position: atSelection(api, editorPosition(api)) });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

/** With `show`, the database of that id, or `file:` and the path of an SQLite file. */
export function showDatabase(api: DockviewApi, show?: string) {
  if (!allowed("database", () => showDatabase(api, show))) return;
  const open = api.getPanel("database");
  if (open) return show && open.api.updateParameters({ show, turn: Date.now() }), bring(api, open), open.api.setActive();
  addCard(api, { id: "database", component: "database", title: "Database", params: { show, turn: Date.now() }, position: atSelection(api, editorPosition(api)) });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

export function showIssues(api: DockviewApi) {
  if (!allowed("issues", () => showIssues(api))) return;
  const open = api.getPanel("issues");
  if (open) return bring(api, open), open.api.setActive();
  addCard(api, { id: "issues", component: "issues", title: "Issues", position: atSelection(api, editorPosition(api)) });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

export function showChat(api: DockviewApi) {
  if (!allowed("chat", () => showChat(api))) return;
  const open = api.getPanel("chat");
  if (open) return bring(api, open), open.api.setActive();
  // Beside the code, so both are in sight.
  addCard(api, { id: "chat", component: "chat", title: "Chat", initialWidth: 400, position: besideFiles(api, "right") ?? atSelection(api, { direction: "right" as const }) });
}

export function showAi(api: DockviewApi) {
  if (!allowed("ai", () => showAi(api))) return;
  const open = api.getPanel("ai");
  if (open) return bring(api, open), open.api.setActive();
  addCard(api, { id: "ai", component: "ai", title: "AI Completion", position: atSelection(api, editorPosition(api)) });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

/** The project folder of each Workspace's dock, for what must start another window. */
export const rootOf = new WeakMap<DockviewApi, string>();

/**
 * With `url`, the card goes there. With `preview.ownWindow` on, the project's preview window does,
 * and with the preview off, the system browser.
 */
export function showPreview(api: DockviewApi, url?: string) {
  if (!isOn("preview")) {
    if (!url) allowed("preview", () => showPreview(api));
    if (url) openOutside(url).catch((e) => message(String(e), { title: "Open in browser", kind: "error" }));
    return;
  }
  const root = rootOf.get(api);
  if (root && setting("preview.ownWindow")) {
    openPreviewWindow(root, url).catch((e) => message(String(e), { title: "Web Preview", kind: "error" }));
    return;
  }
  openInPreview(api, url ? { url, page: undefined, asked: Date.now() } : undefined);
}

/** Shows an HTML file of the project, by its path in it. */
export const showPage = (api: DockviewApi, page: string) => openInPreview(api, { page, url: undefined, asked: Date.now() });

function openInPreview(api: DockviewApi, to?: { url?: string; page?: string; asked: number }) {
  const params = to ?? {};
  const open = api.getPanel("preview");
  if (open) {
    bring(api, open);
    if (to) open.api.updateParameters(params);
    return open.api.setActive();
  }
  // Beside the code, so both are in sight.
  const editor = api.panels.find((p) => !stashed(p) && ["editor", "empty"].includes(p.view.contentComponent));
  addCard(api, {
    id: "preview",
    component: "preview",
    title: "Preview",
    params,
    position: atSelection(api, editor ? { referencePanel: editor, direction: "right" as const } : { direction: "right" as const }),
  });
}

/** Closes the cards of plugins that were turned off, also those that wait in the stash. */
export function closeOff(api: DockviewApi) {
  const off = cardsOff();
  const panels = api.panels.filter((p) => off.includes(p.view.contentComponent ?? ""));
  if (!panels.length) return;
  const focused = document.activeElement;
  closeCards(api, panels);
  // The card that comes forward takes the focus, also from under Settings, where the switch is.
  if (focused instanceof HTMLElement && focused.isConnected) focused.focus();
}

/** Chrome's developer tools for a preview page, in a card under the preview. Shown again closes it. */
export function toggleDevtools(api: DockviewApi, url: string) {
  const open = api.getPanel("devtools");
  if (open && !stashed(open)) return open.api.close();
  showDevtools(api, url);
}

/** Opens the Devtools card if it is not open. Returns whether it was opened now. */
export function showDevtools(api: DockviewApi, url: string): boolean {
  const open = api.getPanel("devtools");
  if (open && !stashed(open)) return false;
  // One that waits in another view would come as a tab over the Preview, for a page it may no longer reach: a new one opens.
  open?.api.close();
  const preview = api.getPanel("preview");
  const panel = addCard(api, {
    id: "devtools",
    component: "devtools",
    title: "Devtools",
    params: { url },
    position: preview ? { referenceGroup: preview.group, direction: "below" } : { direction: "right" },
  });
  // Never a tab of the Preview's own card: when it did not split, it goes below by moving.
  if (preview && panel.group === preview.group) panel.api.moveTo({ group: preview.group, position: "bottom" });
  return true;
}

/** With `newIn`, a folder's path, it also asks for a new request file there. */
export function showRequests(api: DockviewApi, newIn?: string) {
  if (!allowed("http", () => showRequests(api, newIn))) return;
  const asked = newIn === undefined ? undefined : { folder: newIn };
  const open = api.getPanel("requests");
  if (open) {
    bring(api, open);
    if (asked) open.api.updateParameters({ asked });
    return open.api.setActive();
  }
  // It needs room, so it goes beside a selected Project or Tasks card and not into it.
  const narrow = ["files", "tasks"].includes(activeCard(api)?.view.contentComponent ?? "");
  const position = narrow ? editorPosition(api) : atSelection(api, editorPosition(api));
  addCard(api, { id: "requests", component: "requests", title: "HTTP Requests", params: { asked }, position });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

/** `inactive` keeps the keyboard where it is, as when a request is run from its file. */
export function showHttp(api: DockviewApi, inactive = false) {
  if (!allowed("http", () => showHttp(api, inactive))) return;
  const open = api.getPanel("http");
  // A hidden tab comes to the front of its card.
  if (open) {
    bring(api, open);
    if (!inactive || !open.api.isVisible) open.api.setActive();
    return;
  }
  // Beside the code, so both are in sight.
  const editor = activeCard(api) ?? api.panels.find((p) => !stashed(p) && ["editor", "empty"].includes(p.view.contentComponent));
  addCard(api, {
    id: "http",
    component: "http",
    title: "HTTP",
    position: editor ? { referencePanel: editor, direction: "right" } : { direction: "right" },
    inactive,
  });
}

export function showHistory(api: DockviewApi, file: string) {
  if (!allowed("log", () => showHistory(api, file))) return;
  const id = `history:${file}`;
  const open = api.getPanel(id);
  if (open) return bring(api, open), open.api.setActive();
  addCard(api, {
    id,
    component: "history",
    title: `History: ${baseName(file)}`,
    params: { file },
    position: editorPosition(api),
  });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

export function defaultLayout(api: DockviewApi) {
  if (isOn("editor")) addCard(api, { id: "empty", component: "empty", title: "Editor" });
  if (isOn("terminal")) newTerminal(api);
  if (isOn("project")) addFiles(api);
  if (isOn("tasks")) showTasks(api);
}
