/** The window's header, in place of the system title bar. Everything not clickable drags the window. */
import { getCurrentWindow } from "@tauri-apps/api/window";
import { message } from "@tauri-apps/plugin-dialog";
import type { DockviewApi } from "dockview-react";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { gitBranches, readDir, updateReady, type Branches } from "./backend";
import { Dropdown, type Item } from "./Dropdown";
import { resetZoom, useZoom } from "./editor/zoom";
import { fileIcon, folderIcon, icons, logo } from "./icons";
import { useJobs } from "./jobs";
import { runningTooltip } from "./runningTooltip";
import { baseName, newTerminal, openEditor, shortPath, showFiles, showGit, showHttp, showPreview, showProblems, showSettings, showStats, showTasks } from "./project";
import { resetLayout } from "./find/actions";
import { checkout, checkoutOptions } from "./git/branchActions";
import { forget, togglePin, type Recent } from "./recent";
import { settingsFile, useSettings } from "./settings/store";
import { projectTint } from "./glow";
import { CLONE_PROJECT } from "./sync/SharedProjects";
import { useShared } from "./sync/shared";
import { useSync } from "./sync/store";
import { useTasks, type Task } from "./tasks";
import { isTemp } from "./temp";
import { K, MAC } from "./keys";

const mac = MAC;

type Props = {
  root: string;
  /** False while another project is in front. */
  shown: boolean;
  openProjects: string[];
  recent: Recent[];
  onSwitchProject: (root: string) => void;
  onCloseProject: (root: string) => void;
  onOpenProject: () => void;
  onNewTemp: () => void;
  onNewProject: () => void;
  /** Set for a temporary project. */
  onSaveAs?: () => void;
  dock: RefObject<DockviewApi | null>;
  /** True while Search Everywhere is open. */
  searching: boolean;
  onSearch: () => void;
  /** The saved views switcher. */
  views: ReactNode;
  /** Path of the editor in front, or empty. */
  file: string;
  error: string;
  onDismissError: () => void;
};

type Name = "project" | "branch" | "task" | "add" | "settings";

export function TitleBar({ root, shown, recent, dock, file, error, ...props }: Props) {
  const [open, setOpen] = useState<Name>();
  useEffect(() => {
    if (!shown || props.searching) setOpen(undefined);
  }, [shown, props.searching]);
  const toggle = (name: Name) => ({
    open: open === name,
    onToggle: (show: boolean) => setOpen((current) => (show ? name : current === name ? undefined : current)),
  });
  const fullscreen = useFullscreen();
  const zoom = useZoom();
  const updated = useUpdateReady();
  const jobs = useJobs();
  const shared = useShared();
  const sharedPaths = new Set(shared.flatMap((p) => (p.path ? [p.path] : [])));
  const notCloned = shared.filter((p) => !p.path);
  const sharedIcon = <span className="shared-mark" title="Shared between your computers">{icons.shared}</span>;
  const elsewhere = props.openProjects.some((p) => p !== root && jobs.has(p));
  const branches = useBranches(root, open === "branch");
  const tasks = useTaskChoice(root);
  const [hasConfig, setHasConfig] = useState(false);

  useEffect(() => {
    if (open !== "settings") return;
    readDir(root).then((entries) => setHasConfig(entries.some((e) => e.name === "brisa.json")), () => {});
  }, [open, root]);

  const { problems, localProblems, projectProblems, error: settingsError, values } = useSettings();
  const projectOf = (name: string) => ({
    name,
    tint: projectTint(name, values["appearance.glowColors"], values["appearance.glowSpread"]),
  });
  const mistakes = problems.length + localProblems.length + projectProblems.length + (settingsError ? 1 : 0);
  const syncFailed = useSync().status.kind === "attention";

  const run = () => {
    if (tasks.selected && dock.current) newTerminal(dock.current, tasks.selected);
  };
  const openFile = (path: string) => dock.current && openEditor(dock.current, path);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!shown) return;
      if (e.shiftKey && e.code === "F10") run();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  // A name that only exists on a remote becomes a local branch that tracks it.
  const switchBranch = (name: string) => () => void checkout(root, { remote: null, name });
  const branchItems = (heading: string, names: string[]): Item[] =>
    names.length === 0 ? [] : [
      { heading },
      ...names.map((name) => ({
        label: name,
        hint: name === branches.found?.current ? "current" : undefined,
        icon: icons.branch,
        actions: name === branches.found?.current ? undefined : [
          {
            title: "Stash or discard changes, then checkout",
            label: "⋯",
            run: () => void checkoutOptions(root, { remote: null, name }),
          },
        ],
        run: switchBranch(name),
      })),
    ];

  const openItem = (path: string): Item => ({
    label: baseName(path),
    hint: [isTemp(path) ? "temporary" : shortPath(path), path === root && "current"].filter(Boolean).join(", "),
    // The slot is there when idle too, so that the names stay aligned.
    icon: (
      <>
        <span className="job-slot">{jobs.has(path) && <span className="spinner" />}</span>
        {sharedPaths.has(path) && sharedIcon}
      </>
    ),
    accent: sharedPaths.has(path),
    project: projectOf(baseName(path)),
    title: jobs.has(path) ? `Running:\n${jobs.get(path)!.join("\n")}` : undefined,
    actions: [
      {
        title: isTemp(path) ? "Close and delete this temporary project" : "Close project",
        label: "×",
        run: () => props.onCloseProject(path),
      },
    ],
    run: () => props.onSwitchProject(path),
  });
  const section = (heading: string, items: Item[]): Item[] =>
    items.length ? ["separator", { heading }, ...items] : [];
  const projectItems: Item[] = [
    { label: "Open Folder…", hint: K("⌘O"), icon: folderIcon(false), run: props.onOpenProject },
    { label: "New Project…", icon: icons.plus, run: props.onNewProject },
    { label: "New Temp Project", hint: K("⇧⌘N"), icon: icons.plus, run: props.onNewTemp },
    ...(props.onSaveAs ? [{ label: "Save as Project…", icon: folderIcon(true), run: props.onSaveAs }] : []),
    ...section("Open", props.openProjects.filter((p) => !isTemp(p)).map(openItem)),
    ...section("Temporary", props.openProjects.filter(isTemp).map(openItem)),
    ...section(
      "Recent",
      recent.map(({ path, pinned, missing }) => ({
        label: baseName(path),
        hint: missing ? "missing" : shortPath(path),
        icon: sharedPaths.has(path) ? sharedIcon : undefined,
        accent: sharedPaths.has(path),
        project: projectOf(baseName(path)),
        actions: [
          { title: pinned ? "Unpin" : "Pin", label: pinned ? "★" : "☆", run: () => togglePin(path) },
          { title: "Remove from history", label: "×", run: () => forget(path) },
        ],
        run: () => !missing && props.onSwitchProject(path),
      })),
    ),
    ...section(
      "Shared, not on this computer",
      notCloned.map((project) => ({
        label: project.name,
        hint: "clone here",
        title: `${project.key}: shared from your other computers`,
        icon: sharedIcon,
        accent: true,
        project: projectOf(project.name),
        run: () => window.dispatchEvent(new CustomEvent(CLONE_PROJECT, { detail: project })),
      })),
    ),
  ];

  return (
    <header className={mac && !fullscreen ? "titlebar lights" : "titlebar"} data-tauri-drag-region="deep">
      {logo}
      <Dropdown
        {...toggle("project")}
        title={runningTooltip(isTemp(root) ? "Temporary project" : shortPath(root), root, props.openProjects, jobs)}
        items={projectItems}
      >
        <span className={sharedPaths.has(root) ? "badge shared" : "badge"} title={sharedPaths.has(root) ? "Shared between your computers" : undefined}>{initials(baseName(root))}</span>
        <strong className="label">{baseName(root)}</strong>
        {jobs.has(root) && <span className="spinner" />}
        {elsewhere && <span className="elsewhere" />}
        {icons.down}
      </Dropdown>

      {props.onSaveAs && (
        <>
          <span className="temp-mark" title="Deleted when you close it or quit, unless you save it">Temporary</span>
          <button onClick={props.onSaveAs}>Save as Project…</button>
        </>
      )}

      {branches.found && (
        <Dropdown
          {...toggle("branch")}
          title="Git branch"
          search="Switch to branch"
          items={[
            { label: "Commit…", hint: K("⌘K"), run: () => dock.current && showGit(dock.current, "changes", true) },
            { label: "Branches and Log", hint: K("⌘9"), run: () => dock.current && showGit(dock.current, "log") },
            "separator",
            ...branchItems("Local", branches.found.local),
            ...branchItems("Remote", branches.found.remote),
          ]}
        >
          {icons.branch}
          <span className="label">{branches.found.current || "detached HEAD"}</span>
          {icons.down}
        </Dropdown>
      )}

      <div className="location" title={error || file}>
        {error
          ? <span className="error" onClick={props.onDismissError}>{error}</span>
          : file && (
            <>
              {fileIcon(baseName(file))}
              <span className="file">{baseName(file)}</span>
              <span className="path">[{file}]</span>
            </>
          )}
      </div>

      {props.views}

      {updated && (
        <span className="temp-mark" title="A newer Brisa was installed. Quit and open it again to use it.">
          Updated, restart to apply
        </span>
      )}

      {zoom !== 100 && (
        <button className="zoom" title={K("Reset the editor text size (⌘0)")} onClick={resetZoom}>
          {zoom}% {icons.close}
        </button>
      )}

      <Dropdown
        {...toggle("task")}
        title={tasks.selected?.command ?? "No package.json scripts or deno.json tasks"}
        align="right"
        search="Select task"
        disabled={!tasks.selected}
        items={tasks.groups.flatMap(({ dir, tasks: found }): Item[] => [
          { heading: dir === root ? baseName(root) : dir.slice(root.length + 1) },
          ...found.map((task) => ({ label: task.name, hint: task.detail, run: () => tasks.select(task) })),
        ])}
      >
        <span className="label">{tasks.selected?.name ?? "No tasks"}</span>
        {icons.down}
      </Dropdown>
      <button className="run" title={K("Run task (⇧F10)")} disabled={!tasks.selected} onClick={run}>
        {icons.run}
      </button>

      <Dropdown
        {...toggle("add")}
        title="Add card"
        align="right"
        items={[
          { label: "Project", hint: K("⌘1"), run: () => dock.current && showFiles(dock.current) },
          { label: "Tasks", hint: K("⌘2"), run: () => dock.current && showTasks(dock.current) },
          { label: "Git", hint: K("⌘9"), run: () => dock.current && showGit(dock.current) },
          { label: "Terminal", hint: K("⌥F12"), run: () => dock.current && newTerminal(dock.current) },
          { label: "Web Preview", run: () => dock.current && showPreview(dock.current) },
          { label: "Problems", run: () => dock.current && showProblems(dock.current) },
          { label: "Statistics", run: () => dock.current && showStats(dock.current) },
          { label: "HTTP Responses", run: () => dock.current && showHttp(dock.current) },
        ]}
      >
        {icons.plus}
      </Dropdown>
      <button title="Search everywhere (⇧⇧)" onClick={props.onSearch}>
        {icons.search}
      </button>
      <Dropdown
        {...toggle("settings")}
        title={
          mistakes
            ? "Settings (there are problems in the settings files)"
            : syncFailed
              ? "Settings (sync needs attention)"
              : K("Settings (⌘,)")
        }
        align="right"
        items={[
          { label: "Settings", hint: K("⌘,"), run: () => dock.current && showSettings(dock.current) },
          {
            label: "Open settings.json",
            hint: mistakes ? `${mistakes} ${mistakes === 1 ? "problem" : "problems"}` : undefined,
            run: () => void settingsFile().then(openFile, (e) => message(String(e), { kind: "error" })),
          },
          "separator" as const,
          ...(hasConfig ? [{ label: "Edit brisa.json", run: () => openFile(`${root}/brisa.json`) }] : []),
          { label: "Reset Card Layout…", run: () => dock.current && void resetLayout(dock.current) },
        ]}
      >
        {icons.settings}
        {(mistakes > 0 || syncFailed) && <span className="dot" />}
      </Dropdown>

      {!mac && <WindowControls />}
    </header>
  );
}

/** macOS keeps its own traffic lights; other systems get these. */
function WindowControls() {
  const appWindow = getCurrentWindow();
  return (
    <>
      <button title="Minimize" onClick={() => appWindow.minimize()}>{icons.minimize}</button>
      <button title="Maximize" onClick={() => appWindow.toggleMaximize()}>{icons.maximize}</button>
      <button title="Close" onClick={() => appWindow.close()}>{icons.close}</button>
    </>
  );
}

/** The first letter of up to two words, as JetBrains does. */
const initials = (name: string) => {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.slice(0, 2).map((word) => word[0]).join("").toUpperCase();
};

/** The background update of `brisa` replaced the installed app while this one was running. */
function useUpdateReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const check = () => void updateReady().then(setReady, () => {});
    check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, []);
  return ready;
}

function useFullscreen() {
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const appWindow = getCurrentWindow();
    const check = () => appWindow.isFullscreen().then(setFullscreen);
    check();
    const unlisten = appWindow.onResized(check);
    return () => void unlisten.then((off) => off());
  }, []);
  return fullscreen;
}

/** Reloads on file changes, when the window comes back and when the list opens. */
function useBranches(root: string, listing: boolean) {
  const [found, setFound] = useState<Branches | null>(null);
  const reload = () => void gitBranches(root).then(setFound, () => setFound(null));
  useEffect(() => {
    reload();
    window.addEventListener("brisa:fs", reload);
    window.addEventListener("focus", reload);
    return () => {
      window.removeEventListener("brisa:fs", reload);
      window.removeEventListener("focus", reload);
    };
  }, [root, listing]);
  return { found };
}

/** The task the run button starts, remembered per project. */
function useTaskChoice(root: string) {
  const groups = useTasks(root) ?? [];
  const key = `brisa.task:${root}`;
  const [chosen, setChosen] = useState(() => localStorage.getItem(key));
  const id = (task: Task) => `${task.cwd}\n${task.name}`;
  const all = groups.flatMap((g) => g.tasks);
  const selected = all.find((t) => id(t) === chosen) ?? all.find((t) => t.name === "dev" || t.name === "start") ?? all[0];
  const select = (task: Task) => {
    localStorage.setItem(key, id(task));
    setChosen(id(task));
  };
  return { groups, selected, select };
}
