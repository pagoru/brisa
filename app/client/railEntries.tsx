/**
 * The rail's registry: every card that has a button. To add a card, add one entry here (see docs/rail.md);
 * the button, its order, its open mark and its tooltip follow from it.
 */
import type { DockviewApi } from "dockview-react";
import type { ReactNode } from "react";
import { ChatIcon } from "./chat/ChatIcon";
import { icons } from "./icons";
import { byComponent, newTerminal, showAi, showBuckets, showChat, showDatabase, showDocker, showFiles, showGit, showRequests, showIssues, showPreview, showEditor, showProblems, showStats, showUsage, showTasks, showTodos } from "./project";
import { CHAT, hiddenNames, TASKS } from "./railOrder";
import { plugins, pluginOn } from "./plugins/list";
import type { Values } from "./settings/schema";
import { setting, update } from "./settings/store";
import { UsageHover, UsageIcon } from "./usage/UsageRail";

/** `id` names the button in `rail.order` (the component when absent); */
export type RailEntry = { id?: string; component: string; label: string; /** One line for Settings > Rail. */ about: string; hint?: string; icon: ReactNode; /** Shown on hover in place of the label. */ hover?: ReactNode; open: (api: DockviewApi) => void; /** Whether its card is in front, when the kind of card does not say it. */ active?: (api: DockviewApi) => boolean; /** Its panel, for plugins. */ panel?: string; /** Whether there is anything to open, with its plugin on. Absent means always. */ when?: (values: Values) => boolean };

/** A terminal button shows a terminal that is open before it starts another. */
const terminal = (api: DockviewApi) => {
  const open = byComponent(api, "terminal")[0];
  if (open) open.api.setActive();
  else newTerminal(api);
};

export const railEntries: RailEntry[] = [
  { component: "files", label: "Project", about: "The files and folders of the project", hint: "⌘1", icon: icons.folder, open: showFiles },
  { component: "tasks", label: "Tasks", about: "Tasks and scripts of deno.json and package.json", hint: "⌘2", icon: icons.tasks, open: showTasks },
  { component: "changes", label: "Changes", about: "What changed since the last commit", hint: "⌘9", icon: icons.branch, open: (api) => showGit(api, "changes") },
  { component: "log", label: "Log", about: "Commits and branches", hint: "⇧⌘9", icon: icons.log, open: (api) => showGit(api, "log") },
  { component: "issues", label: "Issues", about: "Issues of the project and of GitHub", icon: icons.issues, open: showIssues },
  { component: "empty", label: "Editor", about: "The open files", icon: icons.editor, open: showEditor },
  { component: "terminal", label: "Terminal", about: "A terminal in the project folder", hint: "⌥F12", icon: icons.terminal, open: terminal },
  { component: "preview", label: "Web Preview", about: "The web page you are building", icon: icons.monitor, open: (api) => showPreview(api) },
  { component: "problems", label: "Problems", about: "Errors and warnings of the project", icon: icons.warning, open: showProblems },
  { component: "todo", label: "TODO", about: "TODO and FIXME comments", icon: icons.todo, open: showTodos },
  { component: "stats", label: "Statistics", about: "Lines of code by language", icon: icons.chart, open: showStats },
  { component: "usage", label: "System Usage", about: "CPU, GPU, memory and disk, with live bars", icon: <UsageIcon />, hover: <UsageHover />, open: showUsage },
  { id: "http", component: "requests", label: "HTTP Requests", about: "Requests of the .http files", icon: icons.http, open: (api) => showRequests(api) },
  { component: "docker", label: "Docker", about: "Services of the Compose files", icon: icons.containers, open: showDocker },
  { component: "database", label: "Database", about: "Tables and queries", icon: icons.database, open: (api) => showDatabase(api), when: (values) => values["database.mysql.enabled"] || values["database.krv.enabled"] || values["database.kv.enabled"] || values["database.sqlite.enabled"] },
  { component: "s3", label: "S3 Buckets", about: "Files in S3, R2 and other object storage", icon: icons.bucket, open: showBuckets },
  { component: "ai", label: "AI Completion", about: "Completion with a language model", icon: icons.sparkle, open: showAi },
  { component: CHAT, label: "Chat", about: "Encrypted messages with other people who use Brisa", icon: <ChatIcon />, open: showChat },
];

export const railId = (e: RailEntry) => e.id ?? e.component;
export const railNames = railEntries.map(railId);

/** Background Tasks is no card: `RailTasks` draws it, and its own setting shows it. */
export const tasksEntry: Pick<RailEntry, "label" | "about" | "icon"> = {
  label: "Background Tasks",
  about: "What runs in the background. Off also hides its toasts",
  icon: icons.inbox,
};

/** The plugin that a button belongs to. */
export const railPlugin = (name: string) => plugins.find((it) => it.rail === name)?.id;

/** The plugin behind a button is on, and has something to show. */
export const railReady = (name: string, values: Values) => {
  const plugin = railPlugin(name);
  return (!plugin || pluginOn(plugin, values)) && (railEntries.find((it) => railId(it) === name)?.when?.(values) ?? true);
};

/** Whether the rail shows a button. */
export const inRail = (name: string, values: Values) =>
  name === TASKS ? values["appearance.backgroundTasks"] : railReady(name, values) && !hiddenNames(values["rail.hidden"]).has(name);

/** Shows or hides a button. A hidden one keeps its place in the order. */
export function setInRail(name: string, on: boolean) {
  if (name === TASKS) return update("appearance.backgroundTasks", on);
  const hidden = hiddenNames(setting("rail.hidden"));
  if (on) hidden.delete(name);
  else hidden.add(name);
  update("rail.hidden", [...hidden].join(" ") || undefined);
}
