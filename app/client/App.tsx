import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState } from "react";
import { Workspace } from "./Workspace";

const LAST = "brisa.lastProject";

export function App() {
  const [root, setRoot] = useState(() => localStorage.getItem(LAST));

  const openProject = useCallback(async () => {
    const folder = await open({ directory: true, title: "Open Project" });
    if (!folder) return;
    localStorage.setItem(LAST, folder);
    setRoot(folder);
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

  if (root) return <Workspace key={root} root={root} onOpenProject={openProject} />;
  return (
    <div className="center">
      <h1>Brisa</h1>
      <button className="primary" onClick={openProject}>
        Open Folder (⌘O)
      </button>
    </div>
  );
}
