import { listen } from "@tauri-apps/api/event";
import { MAC } from "./keys";
import { isAction } from "./keymap";
import { open } from "@tauri-apps/plugin-dialog";
import { ask, message } from "./dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { tempDiscard, updateOffer, updateStart, watchUpdates } from "./backend";
import { folderPath, folderPaths } from "./folderPath";
import { remember, useRecent } from "./recent";
import { restartWhenInstalled, setRestartContext, useRestarting } from "./restart";
import { isTemp, type Flush } from "./temp";
import { NewProject } from "./NewProject";
import { CLONE_PROJECT, OPEN_PROJECT } from "./sync/SharedProjects";
import { track } from "./sync/shared";
import { ProjectAsks } from "./plugins/Offer";
import { Start } from "./plugins/Start";
import { through } from "./plugins/host/hooks";
import { PluginLayer } from "./plugins/host/window";
import { useSync } from "./sync/store";
import { BackgroundTasks } from "./BackgroundTasks";
import { startChat } from "./chat/store";
import { Welcome } from "./Welcome";
import { Workspace } from "./Workspace";

const OPEN = "brisa.projects";
const LAST = "brisa.lastProject";
const mac = MAC;

type Projects = { open: string[]; shown: string };

function restore(folder: string | null): Projects {
  const last = folderPath(localStorage.getItem(LAST) ?? "");
  const saved = folderPaths(JSON.parse(localStorage.getItem(OPEN) ?? "null") ?? (last ? [last] : []));
  const shown = folder ?? (last && saved.includes(last) ? last : (saved[0] ?? ""));
  return { open: shown && !saved.includes(shown) ? [...saved, shown] : saved, shown };
}

/** Why a plugin did not let a project open or close. */
const refused = (error: unknown) => void message(error instanceof Error ? error.message : String(error), { title: "Project", kind: "warning" });

/** `folder` comes from the command line and is shown first. */
export function App({ folder, chooseTemp = false }: { folder: string | null; chooseTemp?: boolean }) {
  const [projects, setProjects] = useState(() => restore(folder));
  // A project starts the first time it is shown, then keeps running in the background.
  const [started, setStarted] = useState(() => new Set([projects.shown]));

  // Temporary projects are never written to storage: they do not outlive the window.
  useEffect(() => {
    const { open, shown } = projects;
    const store = () => {
      localStorage.setItem(OPEN, JSON.stringify(open.filter((p) => !isTemp(p))));
      if (!isTemp(shown)) localStorage.setItem(LAST, shown);
    };
    store();
    if (shown && !isTemp(shown)) remember(shown);
    setRestartContext({ folder: shown && !isTemp(shown) ? shown : null, temporary: open.some(isTemp) });
    // Another window may have written its own since: a restart brings back this one's.
    const flush = (e: Event) => void ((e as CustomEvent<Flush>).detail.quitting && store());
    window.addEventListener("brisa:flush", flush);
    return () => window.removeEventListener("brisa:flush", flush);
  }, [projects]);

  useEffect(restartWhenInstalled, []);
  useEffect(watchUpdates, []);
  useEffect(startChat, []);
  const restarting = useRestarting() && <div className="restarting" role="status">Restarting…</div>;

  const history = useRecent();
  const [creating, setCreating] = useState<false | { address?: string; name?: string }>(chooseTemp ? {} : false);
  const newProject = useCallback(() => setCreating({}), []);
  const syncing = useSync().enabled;

  const latest = useRef(projects);
  latest.current = projects;
  const show = useCallback((folder: string) => {
    const root = folderPath(folder);
    // What plugins hook runs in the project in front.
    if (latest.current.open.includes(root)) return bringUp(root);
    through(latest.current.shown, "project.open", async (folder) => bringUp(folderPath(folder)), root).catch(refused);
  }, []);
  const bringUp = useCallback((root: string) => {
    // Leaving a project: drop focus so its editor saves and stops taking keys.
    (document.activeElement as HTMLElement | null)?.blur();
    setStarted((all) => new Set(all).add(root));
    setProjects(({ open }) => ({ open: open.includes(root) ? open : [...open, root], shown: root }));
  }, []);

  /** Closing a temporary project deletes it. */
  const close = (root: string) => void through(root, "project.close", async (folder) => shut(folder), root).catch(refused);
  const shut = (root: string) => {
    const projects = latest.current;
    const index = projects.open.indexOf(root);
    if (index < 0) return;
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

  const newTemp = useCallback(() => setCreating({}), []);

  /** The saved folder takes the temporary project's place. */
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

  // A `brisa://update?commit=` link: install that commit after asking, see docs/app-links.md.
  useEffect(() => {
    const unlisten = listen<string>("install-link", async ({ payload }) => {
      try {
        const { commit, subject, author, place } = await updateOffer(payload);
        const yes = await ask(
          `“${subject}” by ${author}, on ${place} (${commit.slice(0, 8)}).\n\nBuild and install it on this computer? It takes a few minutes and replaces the installed Brisa.`,
          { title: "Install a commit", okLabel: "Install" },
        );
        if (yes) await updateStart("canary", commit);
      } catch (e) {
        await message(String(e), { title: "Install a commit", kind: "error" });
      }
    });
    return () => void unlisten.then((off) => off());
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = isAction(e, "NextProjectWindow") ? 1 : isAction(e, "PreviousProjectWindow") ? -1 : 0;
      const { length } = projects.open;
      if (isAction(e, "OpenFile")) openProject();
      // On macOS the File menu item owns the shortcut.
      else if (!mac && isAction(e, "Brisa.NewTempProject")) newTemp();
      else if (step && length) {
        show(projects.open[(projects.open.indexOf(projects.shown) + step + length) % length]);
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [openProject, newTemp, show, projects]);

  // Shared projects (Settings > Sync): a project with a GitHub origin joins the list.
  useEffect(() => {
    if (projects.shown && !isTemp(projects.shown)) track(projects.shown).catch(console.error);
  }, [projects.shown, syncing]);

  useEffect(() => {
    const open = (e: Event) => show((e as CustomEvent<string>).detail);
    const clone = (e: Event) => {
      const { address, name } = (e as CustomEvent<{ address: string; name: string }>).detail;
      setCreating({ address: address.replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, ""), name });
    };
    // Asked by a plugin, whose hooks have run by now.
    const closing = (e: Event) => shut((e as CustomEvent<string>).detail);
    const opening = (e: Event) => bringUp(folderPath((e as CustomEvent<string>).detail));
    window.addEventListener("brisa:close-project", closing);
    window.addEventListener("brisa:bring-project", opening);
    window.addEventListener(OPEN_PROJECT, open);
    window.addEventListener(CLONE_PROJECT, clone);
    return () => {
      window.removeEventListener("brisa:close-project", closing);
      window.removeEventListener("brisa:bring-project", opening);
      window.removeEventListener(OPEN_PROJECT, open);
      window.removeEventListener(CLONE_PROJECT, clone);
    };
  }, [show]);

  const dialog = creating && (
    <NewProject
      initial={creating.address ? { address: creating.address, name: creating.name ?? "" } : undefined}
      onClose={() => setCreating(false)}
      onCreate={(root) => (setCreating(false), show(root))}
    />
  );

  if (!projects.open.length) {
    return (
      <>
        <Welcome onShow={show} onOpen={openProject} onNewProject={newProject} />
        {dialog}
        {restarting}
        <Start />
        <PluginLayer key="plugins" />
        <BackgroundTasks />
      </>
    );
  }

  const recent = history.filter((p) => !projects.open.includes(p.path));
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
              onNewProject={newProject}
              onSaved={onSaved}
            />
          </div>
        ))}
      {dialog}
      {restarting}
      <Start />
      <PluginLayer key="plugins" />
      {!isTemp(projects.shown) && <ProjectAsks key={projects.shown} root={projects.shown} />}
    </div>
  );
}
