/** The open project, shared with every card, plus the card placement rules. */
import { createContext, useContext } from "react";
import type { DockviewApi, IDockviewPanel } from "dockview-react";

type Position = { line: number; column: number };

export type Project = {
  root: string;
  openFile: (path: string, goto?: Position) => void;
  /** Folders expanded in the file tree, saved with the layout. */
  expanded: Set<string>;
  persist: () => void;
  setCursor: (text: string) => void;
  /** Which types a file is checked with: deno, web or universal. */
  setEnvironment: (path: string, env: string) => void;
};

export const ProjectContext = createContext<Project>(null!);
export const useProject = () => useContext(ProjectContext);

export const baseName = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

const byComponent = (api: DockviewApi, name: string) => api.panels.filter((p) => p.view.contentComponent === name);

/** Where a new editor goes: with the other editors, else above the terminal, else beside the tree. */
function editorPosition(api: DockviewApi) {
  const active = api.activePanel;
  const isEditor = (p?: IDockviewPanel) => ["editor", "empty"].includes(p?.view.contentComponent ?? "");
  const editor = isEditor(active) ? active : api.panels.find(isEditor);
  if (editor) return { referencePanel: editor, direction: "within" as const };
  const terminal = byComponent(api, "terminal")[0];
  if (terminal) return { referencePanel: terminal, direction: "above" as const };
  const files = byComponent(api, "files")[0];
  if (files) return { referencePanel: files, direction: "right" as const };
}

export function openEditor(api: DockviewApi, path: string, goto?: Position) {
  const existing = api.getPanel(path);
  if (existing) {
    existing.api.setActive();
    if (goto) existing.api.updateParameters({ goto });
    return;
  }
  const position = editorPosition(api);
  api.addPanel({ id: path, component: "editor", title: baseName(path), params: { path, goto }, position });
  byComponent(api, "empty").forEach((p) => p.api.close());
}

export function newTerminal(api: DockviewApi) {
  const terminal = byComponent(api, "terminal")[0];
  const editor = api.panels.find((p) => ["editor", "empty"].includes(p.view.contentComponent));
  api.addPanel({
    id: `terminal-${crypto.randomUUID()}`,
    component: "terminal",
    title: "Terminal",
    position: terminal
      ? { referencePanel: terminal, direction: "within" }
      : editor && { referencePanel: editor, direction: "below" },
    initialHeight: 260,
  });
}

export function showFiles(api: DockviewApi) {
  const files = api.getPanel("files");
  if (files) return files.api.setActive();
  api.addPanel({ id: "files", component: "files", title: "Project", position: { direction: "left" }, initialWidth: 260 });
}

export function defaultLayout(api: DockviewApi) {
  api.addPanel({ id: "empty", component: "empty", title: "Editor" });
  newTerminal(api);
  showFiles(api);
}
