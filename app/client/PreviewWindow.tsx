/** A window that shows only the Web Preview of one project. See docs/preview-window.md. */
import type { IDockviewPanelProps } from "dockview-react";
import { useMemo } from "react";
import { PreviewCard } from "./cards/PreviewCard";
import { baseName, ProjectContext, type Project } from "./project";

const KEY = "brisa.previewWindow:";

/** Just enough of the dock for the card: this window has no other cards. */
const dock = { getPanel: () => undefined, addPanel: () => undefined, panels: [], groups: [], activeGroup: undefined };

export function PreviewWindow({ root, url }: { root: string; url: string }) {
  const { project, props } = useMemo(() => {
    const saved = JSON.parse(localStorage.getItem(KEY + root) ?? "{}");
    const params = url ? { ...saved, url, page: undefined, asked: Date.now() } : saved;
    const none = () => {};
    const project: Project = {
      root,
      openFile: none,
      expanded: new Set(),
      persist: none,
      runTask: none,
      showResponses: none,
      openPreview: none,
      setEnvironment: none,
    };
    const api = {
      updateParameters: (next: object) => localStorage.setItem(KEY + root, JSON.stringify({ ...next, asked: undefined })),
      onDidParametersChange: () => ({ dispose: none }),
    };
    return { project, props: { api, containerApi: dock, params } as unknown as IDockviewPanelProps };
  }, [root, url]);
  document.title = `${baseName(root)} – Preview`;
  return (
    <div className="preview-window">
      <div className="preview-window-bar" data-tauri-drag-region>{baseName(root)}</div>
      <ProjectContext.Provider value={project}>
        <PreviewCard {...(props as IDockviewPanelProps<never>)} />
      </ProjectContext.Provider>
    </div>
  );
}
