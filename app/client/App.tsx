import { listen } from "@tauri-apps/api/event";
import { message, open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState } from "react";
import { tempCreate } from "./backend";
import { isTemp } from "./temp";
import { Workspace } from "./Workspace";

const LAST = "brisa.lastProject";
const RECENT = "brisa.recentProjects";
const mac = navigator.userAgent.includes("Mac");

const recentProjects = (): string[] => JSON.parse(localStorage.getItem(RECENT) ?? "[]");

/** `folder` comes from the command line and wins over the last project. */
export function App({ folder: initial }: { folder: string | null }) {
  const [root, setRoot] = useState(() => initial ?? localStorage.getItem(LAST));

  /** Temporary projects of this window. Never written to storage: they do not outlive it. */
  const [temps, setTemps] = useState(() => (initial && isTemp(initial) ? [initial] : []));

  useEffect(() => {
    if (!root || isTemp(root)) return;
    localStorage.setItem(LAST, root);
    const recent = [root, ...recentProjects().filter((p) => p !== root)].slice(0, 12);
    localStorage.setItem(RECENT, JSON.stringify(recent));
  }, [root]);

  const openProject = useCallback(async () => {
    const folder = await open({ directory: true, title: "Open Project" });
    if (folder) setRoot(folder);
  }, []);

  const newTemp = useCallback(() => {
    tempCreate().then(
      (folder) => {
        setTemps((all) => [folder, ...all]);
        setRoot(folder);
      },
      (e) => message(String(e), { title: "Could not create a temporary project", kind: "error" }),
    );
  }, []);

  const onSaved = useCallback((from: string, to: string) => {
    setTemps((all) => all.filter((p) => p !== from));
    setRoot(to);
  }, []);

  useEffect(() => {
    const unlisten = listen("new-temp-project", newTemp);
    return () => void unlisten.then((off) => off());
  }, [newTemp]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && !e.shiftKey && e.code === "KeyO") openProject();
      // On macOS the File menu item owns the shortcut.
      else if (!mac && e.metaKey && e.shiftKey && e.code === "KeyN") newTemp();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [openProject, newTemp]);

  if (root) {
    const others = [...temps, ...recentProjects()].filter((p) => p !== root);
    return (
      <Workspace
        key={root}
        root={root}
        recent={others}
        onSwitchProject={setRoot}
        onOpenProject={openProject}
        onNewTemp={newTemp}
        onSaved={onSaved}
      />
    );
  }
  return (
    <div className="center" data-tauri-drag-region="deep">
      <h1>Brisa</h1>
      <button className="primary" onClick={openProject}>
        Open Folder (⌘O)
      </button>
      <button onClick={newTemp}>New Temp Project (⇧⌘N)</button>
    </div>
  );
}
