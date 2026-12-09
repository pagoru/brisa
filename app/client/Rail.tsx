/** The rail at the right: one button for each card that can be opened from it. */
import type { DockviewApi } from "dockview-react";
import { useEffect, useState, type ReactNode } from "react";
import { icons } from "./icons";
import { K } from "./keys";
import { byComponent, newTerminal, showFiles, showGit, showHttp, showPreview, showProblems, showStats, showTasks } from "./project";

type Entry = { component: string; label: string; hint?: string; icon: ReactNode; open: (api: DockviewApi) => void };

/** A terminal button shows a terminal that is open before it starts another. */
const terminal = (api: DockviewApi) => {
  const open = byComponent(api, "terminal")[0];
  if (open) open.api.setActive();
  else newTerminal(api);
};

const groups: Entry[][] = [
  [
    { component: "files", label: "Project", hint: "⌘1", icon: icons.folder, open: showFiles },
    { component: "tasks", label: "Tasks", hint: "⌘2", icon: icons.tasks, open: showTasks },
    { component: "git", label: "Git", hint: "⌘9", icon: icons.branch, open: (api) => showGit(api) },
    { component: "terminal", label: "Terminal", hint: "⌥F12", icon: icons.terminal, open: terminal },
  ],
  [
    { component: "preview", label: "Web Preview", icon: icons.monitor, open: (api) => showPreview(api) },
    { component: "problems", label: "Problems", icon: icons.warning, open: showProblems },
    { component: "stats", label: "Statistics", icon: icons.chart, open: showStats },
    { component: "http", label: "HTTP Responses", icon: icons.http, open: (api) => showHttp(api) },
  ],
];

export function Rail({ dock }: { dock?: DockviewApi }) {
  const [, update] = useState(0);
  useEffect(() => {
    if (!dock) return;
    const bump = () => update((n) => n + 1);
    const events = [dock.onDidAddPanel(bump), dock.onDidRemovePanel(bump), dock.onDidActivePanelChange(bump), dock.onDidLayoutFromJSON(bump)];
    bump();
    return () => events.forEach((e) => e.dispose());
  }, [dock]);
  return (
    <nav className="rail" aria-label="Cards">
      {groups.map((group, i) => (
        <div key={i} className="rail-group">
          {group.map((entry) => {
            const shown = !!dock && byComponent(dock, entry.component).some((p) => p.api.isActive);
            return (
              <button
                key={entry.component}
                className={shown ? "open" : undefined}
                title={entry.hint ? K(`${entry.label} (${entry.hint})`) : entry.label}
                aria-label={entry.label}
                aria-pressed={shown}
                disabled={!dock}
                onClick={() => dock && entry.open(dock)}
              >
                {entry.icon}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
