/**
 * The rail's registry: every card that has a button. To add a card, add one entry here (see docs/rail.md);
 * the button, its order, its open mark and its tooltip follow from it.
 */
import type { DockviewApi } from "dockview-react";
import type { ReactNode } from "react";
import { ChatIcon } from "./chat/ChatIcon";
import { icons } from "./icons";
import { byComponent, newTerminal, showAi, showChat, showDatabase, showDocker, showFiles, showGit, showRequests, showIssues, showPreview, showEditor, showProblems, showStats, showTasks, showTodos } from "./project";
import type { Values } from "./settings/schema";

/** `id` names the button in `rail.order` (the component when absent); */
export type RailEntry = { id?: string; component: string; label: string; hint?: string; icon: ReactNode; open: (api: DockviewApi) => void; /** Absent means always. */ when?: (values: Values) => boolean };

/** A terminal button shows a terminal that is open before it starts another. */
const terminal = (api: DockviewApi) => {
  const open = byComponent(api, "terminal")[0];
  if (open) open.api.setActive();
  else newTerminal(api);
};

export const railEntries: RailEntry[] = [
  { component: "files", label: "Project", hint: "⌘1", icon: icons.folder, open: showFiles },
  { component: "tasks", label: "Tasks", hint: "⌘2", icon: icons.tasks, open: showTasks },
  { component: "changes", label: "Changes", hint: "⌘9", icon: icons.branch, open: (api) => showGit(api, "changes") },
  { component: "log", label: "Log", hint: "⇧⌘9", icon: icons.log, open: (api) => showGit(api, "log") },
  { component: "issues", label: "Issues", icon: icons.issues, open: showIssues },
  { component: "empty", label: "Editor", icon: icons.editor, open: showEditor },
  { component: "terminal", label: "Terminal", hint: "⌥F12", icon: icons.terminal, open: terminal },
  { component: "preview", label: "Web Preview", icon: icons.monitor, open: (api) => showPreview(api), when: (values) => values["preview.enabled"] },
  { component: "problems", label: "Problems", icon: icons.warning, open: showProblems },
  { component: "todo", label: "TODO", icon: icons.todo, open: showTodos },
  { component: "stats", label: "Statistics", icon: icons.chart, open: showStats },
  { id: "http", component: "requests", label: "HTTP Requests", icon: icons.http, open: (api) => showRequests(api) },
  { component: "docker", label: "Docker", icon: icons.containers, open: showDocker },
  { component: "database", label: "Database", icon: icons.database, open: showDatabase },
  { component: "ai", label: "AI Completion", icon: icons.sparkle, open: showAi, when: (values) => values["ai.completion.enabled"] },
];

/** Always at the bottom, above the line of Background Tasks, so it is not part of the order. */
export const chatEntry: RailEntry = { component: "chat", label: "Chat", icon: <ChatIcon />, open: showChat, when: (values) => values["chat.enabled"] };

export const railId = (e: RailEntry) => e.id ?? e.component;
export const railNames = railEntries.map(railId);
