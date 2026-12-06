import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState } from "react";
import { Workspace } from "./Workspace";

const LAST = "brisa.lastProject";
const RECENT = "brisa.recentProjects";

const recentProjects = (): string[] => JSON.parse(localStorage.getItem(RECENT) ?? "[]");

/** `folder` comes from the command line and wins over the last project. */
export function App({ folder: initial }: { folder: string | null }) {
  const [root, setRoot] = useState(() => initial ?? localStorage.getItem(LAST));

  useEffect(() => {
    if (!root) return;
    localStorage.setItem(LAST, root);
    const recent = [root, ...recentProjects().filter((p) => p !== root)].slice(0, 12);
    localStorage.setItem(RECENT, JSON.stringify(recent));
  }, [root]);

  const openProject = useCallback(async () => {
    const folder = await open({ directory: true, title: "Open Project" });
    if (folder) setRoot(folder);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && !e.shiftKey && e.code === "KeyO") {
        e.preventDefault();
        openProject();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [openProject]);

  if (root) {
    const others = recentProjects().filter((p) => p !== root);
    return <Workspace key={root} root={root} recent={others} onSwitchProject={setRoot} onOpenProject={openProject} />;
  }
  return (
    <div className="center" data-tauri-drag-region="deep">
      <h1>Brisa</h1>
      <button className="primary" onClick={openProject}>
        Open Folder (⌘O)
      </button>
    </div>
  );
}
