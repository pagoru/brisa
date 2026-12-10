/**
 * The rail's registry: every card that has a button. To add a card, add one entry here (see docs/rail.md);
 * the button, its order, its open mark and its tooltip follow from it.
 */
import type { DockviewApi } from "dockview-react";
import type { ReactNode } from "react";
import { icons } from "./icons";
import { categories } from "./settings/schema";
import { byComponent, newTerminal, showFiles, showGit, showHttp, showPreview, showProblems, showSettings, showStats, showTasks } from "./project";

/** `id` names the button in `rail.order` (the component when absent); `page` is the page of the card it opens. */
export type RailEntry = { id?: string; component: string; page?: string; label: string; hint?: string; icon: ReactNode; open: (api: DockviewApi) => void };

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
  { component: "terminal", label: "Terminal", hint: "⌥F12", icon: icons.terminal, open: terminal },
  { component: "preview", label: "Web Preview", icon: icons.monitor, open: (api) => showPreview(api) },
  { component: "problems", label: "Problems", icon: icons.warning, open: showProblems },
  { component: "stats", label: "Statistics", icon: icons.chart, open: showStats },
  { component: "http", label: "HTTP Responses", icon: icons.http, open: (api) => showHttp(api) },
  // Both open the Settings card: the app's settings, and the project's brisa.json page.
  { component: "settings", label: "Settings", hint: "⌘,", icon: icons.settings, open: (api) => {
    // From the project page the card goes back to the app settings.
    const page = (api.getPanel("settings")?.params as { page?: string } | undefined)?.page;
    showSettings(api, page === "project" ? categories[0].id : undefined);
  } },
  { id: "brisa", component: "settings", page: "project", label: "Brisa Settings", icon: icons.config, open: (api) => showSettings(api, "project") },
];

export const railId = (e: RailEntry) => e.id ?? e.component;
export const railNames = railEntries.map(railId);
