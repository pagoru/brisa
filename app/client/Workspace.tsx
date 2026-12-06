import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { DockviewReact, type DockviewApi, type DockviewReadyEvent, type DockviewTheme } from "dockview-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { loadWorkspace, saveWorkspace, watch } from "./backend";
import { EditorCard } from "./cards/EditorCard";
import { FilesCard } from "./cards/FilesCard";
import { startTypeScript } from "./editor/typescript";
import { TasksCard } from "./cards/TasksCard";
import { TerminalCard } from "./cards/TerminalCard";
import { closeTabs, tabMenu } from "./tabs";
import { baseName, defaultLayout, newTerminal, openEditor, ProjectContext, showFiles, showTasks, type Project } from "./project";

const components = {
  files: FilesCard,
  tasks: TasksCard,
  editor: EditorCard,
  terminal: TerminalCard,
  empty: () => <div className="center">Pick a file in the Project card</div>,
};

const theme: DockviewTheme = { name: "islands", className: "dockview-theme-islands", colorScheme: "dark", gap: 6 };

export function Workspace({ root, onOpenProject }: { root: string; onOpenProject: () => void }) {
  const api = useRef<DockviewApi>(null);
  const timer = useRef<number>(undefined);
  const [cursor, setCursor] = useState("");
  const [environments, setEnvironments] = useState<Record<string, string>>({});
  const [active, setActive] = useState("");
  const [error, setError] = useState("");
  const expanded = useRef(new Set<string>());

  const project = useMemo<Project>(() => {
    const save = () => {
      if (!api.current) return;
      const state = { version: 1, layout: api.current.toJSON(), expanded: [...expanded.current] };
      saveWorkspace(root, JSON.stringify(state)).catch((e) => setError(String(e)));
    };
    return {
      root,
      expanded: expanded.current,
      openFile: (path, goto) => api.current && openEditor(api.current, path, goto),
      persist: () => {
        clearTimeout(timer.current);
        timer.current = window.setTimeout(save, 400);
      },
      runTask: (task) => api.current && newTerminal(api.current, task),
      setCursor,
      setEnvironment: (path, env) => setEnvironments((all) => ({ ...all, [path]: env })),
    };
  }, [root]);

  async function onReady(event: DockviewReadyEvent) {
    const saved = await loadWorkspace(root);
    try {
      const state = JSON.parse(saved!);
      state.expanded.forEach((p: string) => expanded.current.add(p));
      event.api.fromJSON(state.layout);
    } catch {
      event.api.clear();
      defaultLayout(event.api);
    }
    api.current = event.api;
    setActive(event.api.activePanel?.id ?? "");
    event.api.onDidLayoutChange(project.persist);
    event.api.onDidActivePanelChange(({ panel }) => {
      setActive(panel?.id ?? "");
      if (panel?.view.contentComponent !== "editor") setCursor("");
    });
  }

  useEffect(() => {
    getCurrentWindow().setTitle(`${baseName(root)} - Brisa`);
    watch(root).catch((e) => setError(String(e)));
    startTypeScript(root).catch((e) => setError(String(e)));
    // Coalesce bursts (installs, builds) into one UI refresh.
    let pending: number | undefined;
    const unlisten = listen("fs-changed", () => {
      pending ??= window.setTimeout(() => {
        pending = undefined;
        window.dispatchEvent(new Event("brisa:fs"));
      }, 250);
    });

    // WebStorm shortcuts that act on cards. Editor shortcuts live in editor/keymap.ts.
    const onKey = (e: KeyboardEvent) => {
      const dock = api.current;
      if (!dock) return;
      const panel = dock.activePanel;
      if (e.metaKey && e.code === "KeyW") {
        if (panel) closeTabs(panel, e.altKey ? "others" : e.shiftKey ? "all" : "this");
      }
      else if (e.metaKey && e.code === "Digit1") showFiles(dock);
      else if (e.metaKey && e.code === "Digit2") showTasks(dock);
      else if (e.altKey && e.code === "F12") newTerminal(dock);
      else if (e.metaKey && e.shiftKey && e.code === "F12") {
        if (dock.hasMaximizedGroup()) dock.exitMaximizedGroup();
        else if (panel) dock.maximizeGroup(panel);
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      unlisten.then((off) => off());
      clearTimeout(pending);
      clearTimeout(timer.current);
    };
  }, [root]);

  return (
    <ProjectContext.Provider value={project}>
      <div className="app">
        <header className="toolbar">
          <strong>{baseName(root)}</strong>
          <button onClick={onOpenProject} title="⌘O">Open Folder</button>
          <span className="spacer" />
          <button onClick={() => api.current && showFiles(api.current)} title="⌘1">+ Project</button>
          <button onClick={() => api.current && showTasks(api.current)} title="⌘2">+ Tasks</button>
          <button onClick={() => api.current && newTerminal(api.current)} title="⌥F12">+ Terminal</button>
        </header>
        <main className="cards">
          <DockviewReact
            theme={theme}
            components={components}
            onReady={onReady}
            getTabContextMenuItems={tabMenu}
            watermarkComponent={() => <div className="center">Use + Project or + Terminal to add a card</div>}
            defaultRenderer="always"
            disableFloatingGroups
          />
        </main>
        <footer className="statusbar">
          <span className={error ? "error" : ""}>{error || root}</span>
          <span>{[environments[active] && `${environments[active]} types`, cursor].filter(Boolean).join("   ")}</span>
        </footer>
      </div>
    </ProjectContext.Provider>
  );
}
