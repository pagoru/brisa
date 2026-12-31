import "./find/find.css";
/** The window's header, in place of the system title bar. Everything not clickable drags the window. */
import type { DockviewApi } from "dockview-react";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { gitBranches, gitSyncing, type Syncing, openWindow, updateReady, type Branches } from "./backend";
import { Dropdown, type Item } from "./Dropdown";
import { resetZoom, useZoom } from "./editor/zoom";
import { fileIcon, folderIcon, icons, logo, stopIcon } from "./icons";
import { useJobs } from "./jobs";
import { runningTooltip } from "./runningTooltip";
import { baseName, shortPath, showGit, shownPath, showSettings } from "./project";
import * as git from "./git/api";
import { checkout, checkoutOptions, newBranch } from "./git/branchActions";
import { attempt, operate } from "./git/repo";
import { push } from "./git/sync";
import { forget, togglePin, type Recent } from "./recent";
import { anyPanel, isOn } from "./plugins/store";
import { ContextMenu, NameDialog, type MenuAt, type Question } from "./git/popups";
import { SlotOf } from "./plugins/host/kit";
import { readyItems } from "./plugins/host/menus";
import { useHidden, useReplaced } from "./plugins/host/window";
import { usePluginEntries } from "./plugins/host/rail";
import { inRail, railEntries, railId } from "./railEntries";
import { railItems, railOrder, TASKS } from "./railOrder";
import { useSettings } from "./settings/store";
import { useSync } from "./sync/store";
import { projectTint } from "./glow";
import { ProjectBadge } from "./ProjectBadge";
import { CLONE_PROJECT } from "./sync/SharedProjects";
import { useShared } from "./sync/shared";
import { UsageHeader, useUsageOf } from "./usage/UsageRail";
import { FolderFilter } from "./find/FolderFilter";
import { runId } from "./runState";
import { isLive, runOf, runTask, stopRun, useRuns } from "./runs";
import { useFolderTasks, useTasks, type Task } from "./tasks";
import { isTemp } from "./temp";
import { K, MAC } from "./keys";
import { useFullscreen, WindowControls } from "./WindowControls";
import { isAction } from "./keymap";
import { shortcut, withShortcut } from "./keymap";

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

/** What plugins add to a list of the title bar. */
const asItems = (items: ReturnType<typeof readyItems>): Item[] => items.map((it) => (it === "separator" ? it : { label: it.label, hint: it.hint, run: it.run }));

type Name = "project" | "branch" | "task";

/** The list action that opens a folder in a new window. */
const newWindow = (path: string) => ({
  title: `Open in new window (${MAC ? "⌘" : "Ctrl"}+click)`,
  label: icons.newWindow,
  run: () => void openWindow(path).catch(() => {}),
});

export function TitleBar({ root, shown, recent, dock, file, error, ...props }: Props) {
  const [open, setOpen] = useState<Name>();
  useEffect(() => {
    if (!shown || props.searching) setOpen(undefined);
  }, [shown, props.searching]);
  const toggle = (name: Name) => ({
    open: open === name,
    onToggle: (show: boolean) => setOpen((current) => (show ? name : current === name ? undefined : current)),
  });
  const hidden = useHidden(root);
  const replaced = useReplaced(root, "header");
  const fullscreen = useFullscreen();
  const zoom = useZoom();
  const updated = useUpdateReady();
  const jobs = useJobs();
  const shared = useShared();
  const sharedPaths = new Set(shared.flatMap((p) => (p.path ? [p.path] : [])));
  const notCloned = shared.filter((p) => !p.path);
  const sharedIcon = <span className="shared-mark" title="Shared between your computers">{icons.shared}</span>;
  // The slot is there for every card, so that the names start at the same place.
  const sharedSlot = (shared: boolean) => <span className="shared-slot">{shared && sharedIcon}</span>;
  const elsewhere = props.openProjects.some((p) => p !== root && jobs.has(p));
  const branches = useBranches(root, open === "branch", isOn("git"));
  const syncing = useSyncing(root, open === "branch");
  const tasks = useTaskChoice(root);
  const inFolder = useFolderTasks(root, tasks.groups);

  const { values, problems, localProblems, projectProblems, error: settingsError } = useSettings();
  useUsageOf(root, dock, values["usage.enabled"]);
  const syncFailed = useSync().status.kind === "attention";
  const mistakes = [...problems, ...localProblems, ...projectProblems].filter((p) => !p.note).length + (settingsError ? 1 : 0);
  const projectOf = (name: string) => ({
    name,
    tint: projectTint(name, values),
  });

  const started = useRuns(root);
  const running = (task: Task) => isLive(runOf(started, root, task));
  const selectedRunning = !!tasks.selected && running(tasks.selected);
  const stop = () => {
    if (tasks.selected) stopRun(runId(root, tasks.selected));
  };

  const run = () => {
    if (tasks.selected && dock.current) runTask(dock.current, tasks.selected);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!shown) return;
      if (isOn("tasks") && isAction(e, "Run")) selectedRunning ? stop() : run();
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

  const [question, setQuestion] = useState<Question>();
  /** The same as the buttons of Changes and Log. */
  const gitItems = ({ current }: Branches): Item[] => {
    const { ahead, follows, remotes } = syncing;
    const away = remotes ? undefined : "This repository has no remote. Changes offers to add one";
    const pull = away ?? (!follows ? "This branch follows no remote branch" : undefined);
    return [
      { label: "Fetch", title: away, disabled: !!away, run: () => void attempt(root, "Fetch failed", () => git.fetch(root)) },
      pull ? { label: "Pull", title: pull, disabled: true, run: () => {} } : {
        label: "Pull",
        items: [
          { label: "Pull with Merge", run: () => void operate(root, "Pull", () => git.pull(root, false)) },
          { label: "Pull with Rebase", run: () => void operate(root, "Pull", () => git.pull(root, true)) },
        ],
      },
      {
        label: "Push…",
        title: away ?? (current ? undefined : "No branch is checked out"),
        disabled: !!away || !current,
        hint: ahead ? `${ahead} ${ahead === 1 ? "commit" : "commits"}` : undefined,
        run: () => void push(root),
      },
      { label: "New Branch…", run: () => setQuestion(newBranch(root, "HEAD", current || "HEAD")) },
      "separator",
    ];
  };

  const openItem = (path: string): Item => ({
    label: baseName(path),
    hint: [isTemp(path) ? "temporary" : shortPath(path), path === root && "current"].filter(Boolean).join(", "),
    // The slot is there when idle too, so that the names stay aligned.
    icon: (
      <>
        <span className="job-slot">{jobs.has(path) && <span className="spinner" />}</span>
        {sharedSlot(sharedPaths.has(path))}
      </>
    ),
    project: projectOf(baseName(path)),
    title: jobs.has(path) ? `Running:\n${jobs.get(path)!.join("\n")}` : undefined,
    runModified: isTemp(path) ? undefined : () => void openWindow(path).catch(() => {}),
    actions: [
      ...(isTemp(path) ? [] : [newWindow(path)]),
      {
        title: isTemp(path) ? "Close and delete this temporary project" : "Close project",
        label: icons.close,
        run: () => props.onCloseProject(path),
      },
    ],
    run: () => props.onSwitchProject(path),
  });
  const section = (heading: string, items: Item[]): Item[] =>
    items.length ? ["separator", { heading }, ...items] : [];
  const projectItems: Item[] = [
    { label: "Open Folder…", hint: shortcut("OpenFile"), icon: folderIcon(false), run: props.onOpenProject },
    { label: "New Project…", hint: shortcut("Brisa.NewTempProject"), icon: icons.plus, run: props.onNewProject },
    ...(props.onSaveAs ? [{ label: "Save as Project…", icon: folderIcon(true), run: props.onSaveAs }] : []),
    ...asItems(readyItems(root, "header.project", root)),
    ...section("Open", props.openProjects.filter((p) => !isTemp(p)).map(openItem)),
    ...section("Temporary", props.openProjects.filter(isTemp).map(openItem)),
    ...section(
      "Recent",
      recent.map(({ path, pinned, missing }) => ({
        label: baseName(path),
        hint: missing ? "missing" : shortPath(path),
        icon: sharedSlot(sharedPaths.has(path)),
        project: projectOf(baseName(path)),
        runModified: missing ? undefined : () => void openWindow(path).catch(() => {}),
        actions: [
          ...(missing ? [] : [newWindow(path)]),
          { title: pinned ? "Unpin" : "Pin", label: pinned ? icons.starFilled : icons.star, run: () => togglePin(path) },
          { title: "Remove from history", label: icons.close, run: () => forget(path) },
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
        icon: sharedSlot(true),
        project: projectOf(project.name),
        run: () => window.dispatchEvent(new CustomEvent(CLONE_PROJECT, { detail: project })),
      })),
    ),
  ];

  if (replaced) {
    return (
      <header className={mac && !fullscreen ? "titlebar lights" : "titlebar"} data-tauri-drag-region="deep">
        <div className="plugin-header">{replaced}</div>
        {!mac && <WindowControls />}
      </header>
    );
  }
  return (
    <header className={mac && !fullscreen ? "titlebar lights" : "titlebar"} data-tauri-drag-region="deep">
      {!hidden("logo") && logo}
      {!hidden("project") && <Dropdown
        {...toggle("project")}
        title={runningTooltip(isTemp(root) ? "Temporary project" : shortPath(root), root, props.openProjects, jobs)}
        items={projectItems}
      >
        <ProjectBadge name={baseName(root)} shared={sharedPaths.has(root)} />
        <strong className="label">{baseName(root)}</strong>
        {jobs.has(root) && <span className="spinner" />}
        {elsewhere && <span className="elsewhere" />}
        {icons.down}
      </Dropdown>}

      {props.onSaveAs && (
        <>
          <span className="temp-mark" title="Deleted when you close it or quit, unless you save it">Temporary</span>
          <button onClick={props.onSaveAs}>Save as Project…</button>
        </>
      )}

      {branches.found && !hidden("branch") && (
        <Dropdown
          {...toggle("branch")}
          title="Git branch"
          search="Switch to branch"
          items={[
            ...gitItems(branches.found),
            ...(isOn("changes") ? [{ label: "Commit…", hint: shortcut("CheckinProject"), run: () => dock.current && showGit(dock.current, "changes", true) }] : []),
            ...(isOn("log") ? [{ label: "Branches and Log", hint: shortcut("ActivateVersionControlToolWindow"), run: () => dock.current && showGit(dock.current, "log") }] : []),
            ...(isOn("changes") || isOn("log") ? ["separator" as const] : []),
            ...branchItems("Local", branches.found.local),
            ...branchItems("Remote", branches.found.remote),
            ...asItems(readyItems(root, "header.branch", branches.found.current)),
          ]}
        >
          {icons.branch}
          <span className="label">{branches.found.current || "detached HEAD"}</span>
          {icons.down}
        </Dropdown>
      )}

      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}

      <SlotOf root={root} name="header.left" />
      <div className="location" title={error || file}>
        {error
          ? <span className="error" onClick={props.onDismissError}>{error}</span>
          : file && isOn("project") && !hidden("path") && (
            <>
              {fileIcon(baseName(file))}
              <span className="file">{baseName(file)}</span>
              {shownPath(root, file, inFolder.folder) !== baseName(file) && <span className="path">[{shownPath(root, file, inFolder.folder)}]</span>}
              <SlotOf root={root} name="header.path" data={{ path: file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file }} />
            </>
          )}
      </div>

      {!hidden("views") && props.views}

      {updated && (
        <span className="temp-mark" title="A newer Brisa was installed. Quit and open it again to use it.">
          Updated, restart to apply
        </span>
      )}

      {values["usage.enabled"] && values["usage.header"] && <UsageHeader dock={dock} />}

      {zoom !== 100 && (
        <button className="zoom" title={withShortcut("Reset the editor text size", "EditorResetFontSize")} onClick={resetZoom}>
          {zoom}% {icons.close}
        </button>
      )}

      {isOn("tasks") && !hidden("tasks") && (
        <>
          <Dropdown
            {...toggle("task")}
            title={tasks.selected?.command ?? "No package.json or composer.json scripts, deno.json tasks or Cargo packages"}
            align="right"
            search="Select task"
            extra={<FolderFilter folder={inFolder.folder} files={inFolder.files} onChange={inFolder.setFolder} />}
            disabled={!tasks.selected}
            items={inFolder.groups.flatMap(({ dir, tasks: found }): Item[] => [
              { heading: dir === root ? baseName(root) : dir.slice(root.length + 1) },
              ...found.map((task) => ({
                label: task.name,
                hint: task.detail,
                title: running(task) ? "Running" : undefined,
                // The slot is there when idle too, so that the names stay aligned.
                icon: <span className="stop-slot">{running(task) && <span className="spinner" />}</span>,
                run: () => tasks.select(task),
              })),
            ])}
          >
            {selectedRunning && <span className="spinner" />}
            <span className="label">{tasks.selected?.name ?? "No tasks"}</span>
            {icons.down}
          </Dropdown>
          {selectedRunning
            ? (
              <button className="stop" title={withShortcut("Stop task", "Run")} onClick={stop}>
                {stopIcon}
              </button>
            )
            : (
              <button className="run" title={withShortcut("Run task", "Run")} disabled={!tasks.selected} onClick={run}>
                {icons.run}
              </button>
            )}
        </>
      )}

      <SlotOf root={root} name="header.right" />
      {isOn("search") && !hidden("search") && (
        <button title="Search everywhere (⇧⇧)" onClick={props.onSearch}>
          {icons.search}
        </button>
      )}
      <PanelsButton dock={dock} root={root} />
      {!hidden("settings") && <button
        className="settings-button"
        title={withShortcut("Settings", "ShowSettings") + (mistakes ? " (there are problems in the settings files)" : syncFailed ? " (sync needs attention)" : "")}
        aria-label="Settings"
        onClick={() => showSettings()}
      >
        {icons.settings}
        {(mistakes > 0 || syncFailed) && <span className="dot" />}
      </button>}
      {!mac && <WindowControls />}
    </header>
  );
}

/** While the rail is off, it lists the panels, so that each stays in reach. */
function PanelsButton({ dock, root }: Pick<Props, "dock" | "root">) {
  const added = usePluginEntries(root);
  const entries = [...railEntries, ...added];
  const { values } = useSettings();
  const [menu, setMenu] = useState<MenuAt>();
  if (values["rail.enabled"] || !(anyPanel() || added.length)) return null;
  const items = railItems(railOrder(values["rail.order"], entries.map(railId)), (name) => name !== TASKS && inRail(name, values))
    .flatMap((name) => entries.find((it) => railId(it) === name) ?? [])
    .map((it) => ({ label: it.label, hint: it.hint && K(it.hint), run: () => dock.current && it.open(dock.current) }));
  return (
    <>
      <button
        title="Panels"
        aria-label="Panels"
        onClick={(e) => {
          const at = e.currentTarget.getBoundingClientRect();
          setMenu({ x: at.left, y: at.bottom + 4, items });
        }}
      >
        {icons.panelRight}
      </button>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </>
  );
}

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

/** Reloads on file changes, when the window comes back and when the list opens. */
function useBranches(root: string, listing: boolean, on: boolean) {
  const [found, setFound] = useState<Branches | null>(null);
  useEffect(() => {
    if (!on) return setFound(null);
    let current = true;
    // An answer can come after Git was turned off.
    const take = (it: Branches | null) => current && setFound(it);
    const reload = () => void gitBranches(root).then(take, () => take(null));
    reload();
    window.addEventListener("brisa:fs", reload);
    window.addEventListener("focus", reload);
    return () => {
      current = false;
      window.removeEventListener("brisa:fs", reload);
      window.removeEventListener("focus", reload);
    };
  }, [root, listing, on]);
  return { found };
}

/** What can be pulled and pushed, looked up each time the list opens. Until it is known, everything can. */
function useSyncing(root: string, listing: boolean) {
  const [found, setFound] = useState<Syncing>(ANYTHING);
  useEffect(() => {
    if (!listing) return;
    let current = true;
    const take = (it: Syncing) => current && setFound(it);
    gitSyncing(root).then(take, () => take(ANYTHING));
    return () => {
      current = false;
      setFound(ANYTHING);
    };
  }, [root, listing]);
  return found;
}
const ANYTHING: Syncing = { ahead: null, follows: true, remotes: true };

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
