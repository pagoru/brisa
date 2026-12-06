import { listen } from "@tauri-apps/api/event";
import { message, open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState } from "react";
import { tempCreate, tempDiscard } from "./backend";
import { logo } from "./icons";
import { isTemp } from "./temp";
import { Workspace } from "./Workspace";

const OPEN = "brisa.projects";
const LAST = "brisa.lastProject";
const RECENT = "brisa.recentProjects";
const mac = navigator.userAgent.includes("Mac");

type Projects = { open: string[]; shown: string };

const recentProjects = (): string[] => JSON.parse(localStorage.getItem(RECENT) ?? "[]");

function restore(folder: string | null): Projects {
  const last = localStorage.getItem(LAST);
  const saved: string[] = JSON.parse(localStorage.getItem(OPEN) ?? "null") ?? (last ? [last] : []);
  const shown = folder ?? (last && saved.includes(last) ? last : (saved[0] ?? ""));
  return { open: shown && !saved.includes(shown) ? [...saved, shown] : saved, shown };
}

/** `folder` comes from the command line and is shown first. */
export function App({ folder }: { folder: string | null }) {
  const [projects, setProjects] = useState(() => restore(folder));
  // A project starts the first time it is shown, then keeps running behind its tab.
  const [started, setStarted] = useState(() => new Set([projects.shown]));

  // Temporary projects are never written to storage: they do not outlive the window.
  useEffect(() => {
    const { open, shown } = projects;
    localStorage.setItem(OPEN, JSON.stringify(open.filter((p) => !isTemp(p))));
    if (isTemp(shown)) return;
    localStorage.setItem(LAST, shown);
    if (!shown) return;
    const recent = [shown, ...recentProjects().filter((p) => p !== shown)].slice(0, 12);
    localStorage.setItem(RECENT, JSON.stringify(recent));
  }, [projects]);

  const show = useCallback((root: string) => {
    // Leaving a project: drop focus so its editor saves and stops taking keys.
    (document.activeElement as HTMLElement | null)?.blur();
    setStarted((all) => new Set(all).add(root));
    setProjects(({ open }) => ({ open: open.includes(root) ? open : [...open, root], shown: root }));
  }, []);

  /** Closing a temporary project deletes it. */
  const close = (root: string) => {
    const index = projects.open.indexOf(root);
    const rest = projects.open.filter((p) => p !== root);
    const shown = projects.shown === root ? (rest[Math.min(index, rest.length - 1)] ?? "") : projects.shown;
    setStarted((all) => new Set([...all, shown].filter((p) => p !== root)));
    setProjects({ open: rest, shown });
    // Once its editors and terminals are gone. What fails here is deleted on quit.
    if (isTemp(root)) setTimeout(() => tempDiscard(root).catch(console.error), 500);
  };

  const openProject = useCallback(async () => {
    const picked = await open({ directory: true, title: "Open Project" });
    if (picked) show(picked);
  }, [show]);

  const newTemp = useCallback(() => {
    tempCreate().then(show, (e) => message(String(e), { title: "Could not create a temporary project", kind: "error" }));
  }, [show]);

  /** The saved folder takes the temporary project's tab. */
  const onSaved = useCallback((from: string, to: string) => {
    setStarted((all) => new Set([...all, to].filter((p) => p !== from)));
    setProjects(({ open }) => ({
      open: open.filter((p) => p !== to).map((p) => (p === from ? to : p)),
      shown: to,
    }));
  }, []);

  useEffect(() => {
    const unlisten = listen("new-temp-project", newTemp);
    return () => void unlisten.then((off) => off());
  }, [newTemp]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = e.code === "BracketRight" ? 1 : e.code === "BracketLeft" ? -1 : 0;
      const { length } = projects.open;
      if (e.metaKey && !e.shiftKey && e.code === "KeyO") openProject();
      // On macOS the File menu item owns the shortcut.
      else if (!mac && e.metaKey && e.shiftKey && e.code === "KeyN") newTemp();
      else if (e.metaKey && e.altKey && step && length) {
        show(projects.open[(projects.open.indexOf(projects.shown) + step + length) % length]);
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [openProject, newTemp, show, projects]);

  if (!projects.open.length) {
    return (
      <div className="center" data-tauri-drag-region="deep">
        {logo}
        <h1>Brisa</h1>
        <button className="primary" onClick={openProject}>
          Open Folder (⌘O)
        </button>
        <button onClick={newTemp}>New Temp Project (⇧⌘N)</button>
      </div>
    );
  }

  const recent = recentProjects().filter((p) => !projects.open.includes(p));
  return (
    <div className="projects">
      {projects.open
        .filter((root) => started.has(root))
        .map((root) => (
          <div key={root} className="project" inert={root !== projects.shown}>
            <Workspace
              root={root}
              shown={root === projects.shown}
              openProjects={projects.open}
              recent={recent}
              onSwitchProject={show}
              onCloseProject={close}
              onOpenProject={openProject}
              onNewTemp={newTemp}
              onSaved={onSaved}
            />
          </div>
        ))}
    </div>
  );
}
