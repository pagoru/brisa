import { RecoveryDialog } from "./recovery/RecoveryDialog";
import { TrustDialog } from "./trust/TrustDialog";
import { listen } from "@tauri-apps/api/event";
import { whenQuiet } from "./typing";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { DockviewReact, type DockviewApi, type DockviewReadyEvent, type DockviewTheme, type IDockviewHeaderActionsProps, type IDockviewPanel } from "dockview-react";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useAutoFetch } from "./git/autoFetch";
import { changed } from "./git/repo";
import { loadWorkspace, saveWorkspace, templateEntry, unwatch, watch } from "./backend";
import { EditorCard } from "./cards/EditorCard";
import { FilesCard } from "./cards/FilesCard";
import { DevtoolsCard } from "./cards/DevtoolsCard";
import { PreviewCard } from "./cards/PreviewCard";
import { MAC, isMod } from "./keys";
import { onDoubleShift } from "./find/doubleShift";
import { actionOf, type ActionId } from "./keymap";
import { placesOf } from "./navigation";
import type { Tab } from "./find/everywhere";
import { FindInFiles } from "./find/FindInFiles";
import { RecentFiles } from "./find/RecentFiles";
import { SearchEverywhere } from "./find/SearchEverywhere";
import { krvClose } from "./database/krv/api";
import { stopTypeScript } from "./editor/typescript";
import { stopServers } from "./lsp/session";
import { flushHistory, loadHistory } from "./workflows";
import { resetZoom, zoomIn, zoomOut } from "./editor/zoom";
import { ChangesCard, LogCard } from "./git/GitCard";
import { HistoryCard } from "./git/HistoryCard";
import { Glow, useProjectGlow } from "./glow";
import { icons } from "./icons";
import { applyMinimized, fitMinimized, isMinimized, toggleMaximize, toggleMinimize } from "./minimize";
import { edgeHover, edgePress } from "./minimizeDrag";
import { Rail } from "./Rail";
import { BackgroundTasks } from "./BackgroundTasks";
import { endRuns, runTask, showRun } from "./runs";
import { useOnlyFolder, useSearchFolder } from "./find/folder";
import { PanelTab } from "./PanelTab";
import { moveRecent, rememberFile, renameRecent } from "./recentFiles";
import { renamedLayout, type Renamed } from "./rename";
import { TasksCard } from "./cards/TasksCard";
import { TerminalCard } from "./cards/TerminalCard";
import { ProblemsCard } from "./problems/ProblemsCard";
import { TodoCard } from "./todo/TodoCard";
import { SHOW_DATABASE } from "./settings/DatabasesPage";
import { DatabaseCard } from "./database/DatabaseCard";
import { QueryCard } from "./database/QueryCard";
import { TableCard } from "./database/TableCard";
import { DockerCard } from "./docker/DockerCard";
import { IssuesCard } from "./issues/IssuesCard";
import { ChatCard } from "./chat/ChatCard";
import { AiCard } from "./ai/AiCard";
import { StatsCard } from "./stats/StatsCard";
import { UsageCard } from "./usage/UsageCard";
import { S3Card } from "./s3/S3Card";
import { HttpCard } from "./http/HttpCard";
import { RequestsCard } from "./http/RequestsCard";
import { SettingsModal } from "./settings/SettingsModal";
import { setSettingsProject, setting, useSettings, onSettings } from "./settings/store";
import { watchTyping as logTyping } from "./typingTiming";
import { watchStalls } from "./stall";
import { closeTabs, tabMenu } from "./tabs";
import { openZips } from "./archive/zip";
import { message } from "./dialog";
import { isTemp, saveAsProject, type Flush } from "./temp";
import { TitleBar } from "./TitleBar";
import { useToolchain } from "./toolchain";
import type { ProjectViews } from "./views/store";
import { ViewBar } from "./views/ViewBar";
import { GAP, spaced, splitGit, withoutCards, withoutSettings } from "./views/layout";
import type { Recent } from "./recent";
import { keepTabInSight } from "./tabInSight";
import { closeOff, filesHome, keepEditor, setFilesHome, noteEditor, activeCard, leaveStash, stashed, loading, SETTINGS, baseName, hideStash, closeTaskTerminals, defaultLayout, IgnoredFiles, openTerminal, OpenFile, openEditor, ProjectContext, showDatabase, showFiles, showGit, showHttp, showPreview, rootOf, showSettings, showTasks, type Project, useProject } from "./project";
import { allowed, anyPanel, cardsOff, isOn } from "./plugins/store";
import { COMPONENT } from "./plugins/host/cards";
import { runHooked } from "./plugins/host/brisa/run";
import { fullOf, shortOf, tellEditors } from "./plugins/host/editor";
import { hooked, refusal, through } from "./plugins/host/hooks";
import { commandFor } from "./plugins/host/keys";
import { SlotOf } from "./plugins/host/kit";
import { addProject, showProject } from "./plugins/host/projects";
import { changeable, PanelActions, PluginCard, titleOf } from "./plugins/host/window";
import { ApiCard } from "./plugins/ApiCard";
import { ToolsCard } from "./plugins/ToolsCard";
import { useRegistry } from "./plugins/host/registry";
import { showLayersAtOnce } from "./showNow";
import { reportPresence } from "./presence";
import { withShortcut } from "./keymap";

const cards = {
  files: FilesCard,
  tasks: TasksCard,
  editor: EditorCard,
  terminal: TerminalCard,
  changes: ChangesCard,
  log: LogCard,
  preview: PreviewCard,
  devtools: DevtoolsCard,
  history: HistoryCard,
  stats: StatsCard,
  usage: UsageCard,
  s3: S3Card,
  docker: DockerCard,
  issues: IssuesCard,
  chat: ChatCard,
  database: DatabaseCard,
  dbtable: TableCard,
  dbquery: QueryCard,
  ai: AiCard,
  problems: ProblemsCard,
  todo: TodoCard,
  http: () => <HttpCard />,
  requests: RequestsCard,
  "plugin-tools": ToolsCard,
  "plugin-api": ApiCard,
  empty: () => {
    const { root } = useProject();
    return <div className="center">Pick a file in the Project card<SlotOf root={root} name="editor.empty" /></div>;
  },
};
const components = {
  ...Object.fromEntries(Object.entries(cards).map(([name, Card]) => [name, changeable(name, Card as never)])),
  [COMPONENT]: PluginCard,
};

/** Out here because a new function on each render would lay every card out again. */
const Watermark = () => {
  const { values } = useSettings();
  if (anyPanel()) return <div className="center">{values["rail.enabled"] ? "Open a card from the rail" : "Open a card from the panels button in the header, or with its key"}</div>;
  return (
    <div className="center no-panels">
      Every panel is turned off
      <button className="primary" onClick={() => showSettings("plugins")}>Open Plugins</button>
    </div>
  );
};

const theme: DockviewTheme = { name: "islands", className: "dockview-theme-islands", colorScheme: "dark", gap: GAP };

/** Buttons at the end of a card's tab bar. */
function CardActions({ activePanel, group, containerApi }: IDockviewHeaderActionsProps) {
  const { select } = useContext(OpenFile);
  const ignored = useContext(IgnoredFiles);
  const { root } = useProject();
  const [folder] = useSearchFolder(root);
  const [only, setOnly] = useOnlyFolder(root);
  const [, update] = useState(0);
  // The icon follows however the card was maximized or restored.
  useEffect(() => {
    const on = containerApi.onDidMaximizedGroupChange(() => update((n) => n + 1));
    return () => on.dispose();
  }, [containerApi]);
  const [minimized, setMinimized] = useState(() => isMinimized(group));
  // So does this one: by shortcut, by dragging its edge or with a view.
  useEffect(() => {
    const on = containerApi.onDidLayoutChange(() => setMinimized(isMinimized(group)));
    return () => on.dispose();
  }, [containerApi, group]);
  const maximized = group.api.isMaximized();
  const maximize = (
    <button
      className="card-action"
      title={maximized ? withShortcut("Restore Size", "MaximizeToolWindow") : withShortcut("Maximize", "MaximizeToolWindow")}
      aria-label={maximized ? "Restore card size" : "Maximize card"}
      onClick={() => {
        toggleMaximize(containerApi, group);
        update((n) => n + 1);
      }}
    >
      {maximized ? icons.shrink : icons.expand}
    </button>
  );
  const minimize = (
    <button
      className="card-action"
      title={minimized ? withShortcut("Restore", "Brisa.MinimizeCard") : withShortcut("Minimize", "Brisa.MinimizeCard")}
      aria-label={minimized ? "Restore card" : "Minimize card"}
      onClick={() => {
        toggleMinimize(group);
        setMinimized(isMinimized(group));
      }}
    >
      {minimized ? icons.maximize : icons.minimize}
    </button>
  );
  const both = (
    <>
      <PanelActions root={root} component={activePanel?.view.contentComponent} params={activePanel?.params} />
      {maximize}
      {minimize}
    </>
  );
  if (activePanel?.id !== "files") return both;
  return (
    <>
      <button
        className={only ? "card-action on" : "card-action"}
        title={!folder ? "Show Only the Filtered Folder: right-click a folder and pick Filter from Here first" : only ? "Show the Whole Project" : `Show Only ${folder}`}
        aria-label="Show Only the Filtered Folder"
        aria-pressed={only}
        disabled={!folder}
        onClick={() => setOnly(!only)}
      >
        {icons.funnel}
      </button>
      <button
        className="card-action"
        title={ignored.shown ? "Hide Ignored Files" : "Show Ignored Files"}
        aria-label="Show Ignored Files"
        aria-pressed={ignored.shown}
        onClick={ignored.toggle}
      >
        {ignored.shown ? icons.eye : icons.eyeOff}
      </button>
      <button className="card-action" title={withShortcut("Select Opened File", "SelectIn")} aria-label="Select Opened File" onClick={select}>
        {icons.target}
      </button>
      {both}
    </>
  );
}

type Props = {
  root: string;
  shown: boolean;
  openProjects: string[];
  recent: Recent[];
  onSwitchProject: (root: string) => void;
  onCloseProject: (root: string) => void;
  onOpenProject: () => void;
  onNewProject: () => void;
  /** A temporary project was moved to a real folder. */
  onSaved: (from: string, to: string) => void;
};

/** One project: its title bar, cards and services. Hidden projects keep running. */
/** The keymap's actions that act on cards, handled here before the editor sees the key. */
const CARD_ACTIONS = [
  "FindInPath", "RecentFiles", "GotoFile", "GotoAction", "Brisa.MinimizeCard", "CloseContent", "CloseAllEditorsButActive", "CloseAllEditors",
  "EditorIncreaseFontSize", "EditorDecreaseFontSize", "EditorResetFontSize", "ShowSettings", "ActivateProjectToolWindow",
  "Brisa.ShowTasks", "ActivateCommitToolWindow", "ActivateVersionControlToolWindow", "CheckinProject", "SelectIn",
  "Brisa.NewTerminal", "MaximizeToolWindow", "Back", "Forward",
] as const satisfies readonly ActionId[];

export function Workspace({ root, shown: isShown, onSaved, ...titleBar }: Props) {
  const temp = isTemp(root);
  const visible = useRef(isShown);
  visible.current = isShown;
  const api = useRef<DockviewApi>(null);
  const [dockApi, setDockApi] = useState<DockviewApi>();
  const timer = useRef<number>(undefined);
  const [, setEnvironments] = useState<Record<string, string>>({});
  /** The editor shown in the title bar: the last one that had focus. */
  const [file, setFile] = useState("");
  const [asked, setAsked] = useState(0);
  const selectOpened = () => {
    if (!api.current) return;
    showFiles(api.current);
    setAsked(Date.now());
  };
  const opened = useMemo(() => ({ path: file, asked, select: selectOpened }), [file, asked]);
  const [error, setError] = useState("");
  /** Find in Files: 0 while closed. */
  const [finding, setFinding] = useState(0);
  /** Search Everywhere: unset while closed. */
  const [search, setSearch] = useState<{ tab: Tab; at: number; text?: string }>();
  const [recentOpen, setRecentOpen] = useState(false);
  useEffect(() => {
    if (isShown) return;
    setFinding(0);
    setSearch(undefined);
    setRecentOpen(false);
  }, [isShown]);
  // Views make many cards active while they load; only where that ends counts.
  useEffect(() => {
    if (file && !loading.on) rememberFile(root, file);
  }, [root, file]);
  const findText = () => {
    if (!allowed("search", findText)) return;
    setSearch(undefined);
    setRecentOpen(false);
    setFinding(Date.now());
  };
  const showRecent = () => {
    setFinding(0);
    setSearch(undefined);
    if (file) rememberFile(root, file);
    setRecentOpen(true);
  };
  // The key listener lives as long as the project, so it needs the latest one.
  const latestShowRecent = useRef(showRecent);
  latestShowRecent.current = showRecent;
  const searchEverywhere = (tab: Tab, text?: string) => {
    if (!allowed("search", () => searchEverywhere(tab, text))) return;
    setFinding(0);
    setRecentOpen(false);
    setSearch({ tab, at: Date.now(), text });
  };
  // What plugins ask of this window. They keep one object for as long as the project is open.
  const latestFile = useRef(file);
  latestFile.current = file;
  const latestSearch = useRef(searchEverywhere);
  latestSearch.current = searchEverywhere;
  const latestAct = useRef<(action: ActionId) => boolean>(() => false);
  const offProject = useRef(() => {});
  useEffect(() => showProject(root, isShown), [root, isShown]);
  useEffect(() => tellEditors({ root, path: file, kind: "active" }), [root, file]);
  useRegistry();
  const titled = titleOf(root);
  const expanded = useRef(new Set<string>());
  /** This project's saved views, and the view shown last. */
  const [views, setViews] = useState<ProjectViews>({ own: [], current: "", states: {} });
  const latestViews = useRef(views);
  /** This project's choice for ignored files; unset follows `files.showIgnored`. */
  const [showIgnored, setShowIgnored] = useState<boolean>();
  const latestShowIgnored = useRef(showIgnored);

  const layout = () =>
    JSON.stringify({
      version: 1,
      layout: api.current!.toJSON(),
      expanded: [...expanded.current],
      views: latestViews.current.own,
      view: latestViews.current.current,
      viewStates: latestViews.current.states,
      filesHome: filesHome(api.current!),
      showIgnored: latestShowIgnored.current,
    });

  const saveAs = () => {
    if (!api.current) return;
    clearTimeout(timer.current);
    saveAsProject(root, layout).then((to) => {
      if (!to) return;
      moveRecent(root, to);
      onSaved(root, to);
    }, (e) => setError(String(e)));
  };

  const project = useMemo<Project>(() => {
    const save = () => {
      if (!api.current) return;
      saveWorkspace(root, layout()).catch((e) => setError(String(e)));
    };
    return {
      root,
      expanded: expanded.current,
      openFile: (path, goto, preview) => {
        const { current: dock } = api;
        if (!dock) return;
        if (!hooked(root, "editor.open")) return openEditor(dock, path, goto, preview);
        const at = goto?.line ? { line: goto.line, column: (goto.column ?? 0) + 1 } : undefined;
        through(root, "editor.open", async (to, there) => openEditor(dock, fullOf(root, to), there === at ? goto : there && { line: there.line, column: there.column - 1 }, preview), shortOf(root, path), at)
          .catch((error) => message(refusal(path, error), { title: "Open", kind: "warning" }));
      },
      persist: () => {
        clearTimeout(timer.current);
        timer.current = window.setTimeout(save, 400);
      },
      runTask: (task) => {
        if (hooked(root, "tasks.run")) runHooked(root, task);
        else if (api.current) runTask(api.current, task);
      },
      showRun: (id) => api.current && showRun(api.current, id),
      openPreview: (url) => api.current && showPreview(api.current, url),
      showResponses: () => api.current && showHttp(api.current, true),
      setEnvironment: (path, env) => setEnvironments((all) => ({ ...all, [path]: env })),
    };
  }, [root]);

  // A restart does not wait for the pause `persist` takes.
  useEffect(() => {
    const flush = (e: Event) => {
      const { quitting, writes } = (e as CustomEvent<Flush>).detail;
      if (!quitting || !api.current) return;
      clearTimeout(timer.current);
      writes.push(saveWorkspace(root, layout()));
    };
    window.addEventListener("brisa:flush", flush);
    return () => window.removeEventListener("brisa:flush", flush);
  }, [root]);

  // Views left in the background hold tabs too.
  useEffect(() => {
    const follow = (e: Event) => {
      const { root: changed, from, to } = (e as CustomEvent<Renamed>).detail;
      if (changed !== root) return;
      renameRecent(root, from, to);
      const states = Object.fromEntries(
        Object.entries(latestViews.current.states).map(([id, state]) => [id, renamedLayout(state, from, to)]),
      );
      latestViews.current = { ...latestViews.current, states };
      setViews(latestViews.current);
      project.persist();
    };
    window.addEventListener("brisa:renamed", follow);
    return () => window.removeEventListener("brisa:renamed", follow);
  }, [root]);

  async function onReady(event: DockviewReadyEvent) {
    const saved = await loadWorkspace(root);
    try {
      const state = JSON.parse(saved!);
      state.expanded.forEach((p: string) => expanded.current.add(p));
      latestShowIgnored.current = state.showIgnored;
      setShowIgnored(state.showIgnored);
      const layout = withoutSettings(splitGit(state.layout));
      event.api.fromJSON(spaced(withoutCards(layout, cardsOff())) as never);
      latestViews.current = { own: state.views ?? [], current: state.view ?? "", states: state.viewStates ?? {} };
      setViews(latestViews.current);
      setFilesHome(event.api, state.filesHome);
      closeTaskTerminals(event.api);
      applyMinimized(event.api);
    } catch {
      event.api.clear();
      defaultLayout(event.api);
      if (temp) {
        const entry = await templateEntry(root).catch(() => null);
        if (entry && isOn("editor")) openEditor(event.api, entry);
      }
    }
    api.current = event.api;
    rootOf.set(event.api, root);
    showLayersAtOnce(event.api);
    setDockApi(event.api);
    const isEditor = (panel?: IDockviewPanel) => panel?.view.contentComponent === "editor";
    const shown = () => {
      const panels = [activeCard(event.api), ...event.api.groups.filter((g) => g.activePanel && !stashed(g.activePanel)).map((g) => g.activePanel)];
      return panels.find(isEditor)?.id ?? "";
    };
    setFile(shown());
    hideStash(event.api);
    event.api.onDidLayoutFromJSON(() => {
      applyMinimized(event.api);
      hideStash(event.api);
      if (visible.current) reportPresence(event.api, root);
    });
    event.api.onDidLayoutChange(() => {
      if (loading.on) return;
      fitMinimized(event.api);
      hideStash(event.api);
      project.persist();
    });
    keepTabInSight(event.api);
    event.api.onDidActivePanelChange(({ panel }) => {
      noteEditor(panel);
      // Many cards become active while a view loads; the one that stays is told once, after.
      if (visible.current && !loading.on) reportPresence(event.api, root);
      if (isEditor(panel)) setFile(panel!.id);
    });
    offProject.current = addProject({
      root, dock: event.api, project,
      file: () => latestFile.current,
      act: (action) => latestAct.current(action),
      search: (tab, text) => latestSearch.current(tab as Tab ?? "all", text),
      views: () => latestViews.current,
      setViews: (next) => {
        latestViews.current = next;
        setViews(next);
        project.persist();
      },
    }, visible.current);
    event.api.onDidRemovePanel((panel) => {
      // Dockview still has the closed card as the active one here.
      setTimeout(() => setFile((current) => (current === panel.id ? shown() : current)), 0);
      if (loading.on) return;
      const { group } = panel;
      // After dockview has finished removing the card, not in the middle of it: the empty editor takes
      // the place of the last file, and the focus leaves the stash it can be left in.
      setTimeout(() => {
        if (loading.on) return;
        if (["editor", "history"].includes(panel.view.contentComponent ?? "")) keepEditor(event.api, group);
        leaveStash(event.api);
      }, 0);
    });
  }

  // Once opened, Settings stays mounted (hidden) so its page, search and scroll are there when it opens again.
  const [settingsAt, setSettingsAt] = useState<{ page?: string; asked: number }>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => {
    if (!isShown) return setSettingsOpen(false);
    const open = (e: Event) => {
      setSettingsAt((e as CustomEvent).detail);
      setSettingsOpen(true);
    };
    window.addEventListener(SETTINGS, open);
    const show = (e: Event) => {
      setSettingsOpen(false);
      if (api.current) showDatabase(api.current, (e as CustomEvent).detail);
    };
    window.addEventListener(SHOW_DATABASE, show);
    return () => {
      window.removeEventListener(SETTINGS, open);
      window.removeEventListener(SHOW_DATABASE, show);
    };
  }, [isShown]);

  const { values } = useSettings();
  useProjectGlow(isShown ? baseName(root) : "", values);
  // The tab bar that a minimized card shrinks to follows the interface font size.
  useEffect(() => onSettings(() => api.current && !loading.on && fitMinimized(api.current)), []);
  const off = cardsOff().join(" ");
  useEffect(() => {
    if (dockApi) closeOff(dockApi);
  }, [off, dockApi]);
  // Tasks go on without their card, but not without terminals.
  const terminals = isOn("terminal");
  useEffect(() => {
    if (!terminals) endRuns(root);
  }, [terminals, root]);
  // Settings follow the shown project, whose brisa.json may override them.
  useEffect(() => {
    if (isShown) setSettingsProject(root);
  }, [root, isShown]);
  const ignoredShown = showIgnored ?? values["files.showIgnored"];
  const ignoredFiles = useMemo(() => ({
    shown: ignoredShown,
    toggle: () => {
      latestShowIgnored.current = !ignoredShown;
      setShowIgnored(!ignoredShown);
      project.persist();
    },
  }), [ignoredShown, project]);
  const colorScheme = values["appearance.theme"] === "light" ? "light" : "dark";
  // Dockview lays everything out again when these props change. New objects on every render did that
  // on every view switch, file change and setting, so they are kept.
  const dockTheme = useMemo<DockviewTheme>(() => ({ ...theme, colorScheme }), [colorScheme]);
  const tabItems = useMemo(() => tabMenu(root), [root]);
  useAutoFetch(root);
  useToolchain(root, setError);

  useEffect(() => {
    watch(root).catch((e) => setError(String(e)));
    if (setting("debug.stallLog")) watchStalls(() => root);
    if (setting("debug.typingTiming")) logTyping(() => root);
    // The workflow runs of earlier sessions, with their marks.
    void loadHistory(root);
    // Coalesce bursts (installs, builds) into one UI refresh.
    let pending: number | undefined;
    let first: number | undefined;
    // Whether every change of this burst was git's own (a fetch): then the type service has nothing to check.
    let gitOnly = true;
    const listenFor = (name: string, git: boolean) => listen<string>(name, ({ payload }) => {
      if (payload !== root) return;
      if (!git) gitOnly = false;
      // Waits for the burst to end (an install, a process that starts and writes its files), at most 3 s.
      first ??= Date.now();
      clearTimeout(pending);
      pending = window.setTimeout(() => {
        pending = undefined;
        first = undefined;
        // Refreshes of the tree, git status and the type service wait for a pause in typing.
        // Read when it runs, so a file change that waited for a pause is not lost to a later fetch.
        whenQuiet(`fs:${root}`, () => {
          const only = gitOnly;
          gitOnly = true;
          changed(root, only);
        });
      }, Math.min(400, Math.max(0, 3000 - (Date.now() - first))));
    });
    const offs = [listenFor("fs-changed", false), listenFor("git-changed", true)];

    // Shortcuts that act on cards, from the keymap chosen in Settings. Editor ones are in editor/keymap.ts.
    const onKey = (e: KeyboardEvent) => {
      const dock = api.current;
      if (!dock || !visible.current) return;
      const panel = dock.activePanel;
      const mod = isMod(e);
      // On Linux and Windows plain Ctrl keys belong to the terminal; Ctrl+Shift ones stay ours.
      if (!MAC && mod && !e.shiftKey && (e.target as Element).closest?.(".xterm")) return;
      // ⌥⌘W and friends are the switches of the search fields.
      if (mod && e.altKey && (e.target as Element).closest?.("[data-find]")) return;
      const action = actionOf(e, CARD_ACTIONS);
      if (!action) {
        if (!commandFor(root, e, dock)) return;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      act(action, e);
      e.preventDefault();
      e.stopPropagation();
    };
    const act = (action: (typeof CARD_ACTIONS)[number], e?: KeyboardEvent) => {
      const dock = api.current;
      if (!dock) return;
      const panel = dock.activePanel;
      if (action === "Back" || action === "Forward") {
        // There Alt+Left and friends move by words.
        if ((e?.target as Element | undefined)?.closest?.(".xterm, input, textarea")) return;
        const places = placesOf(root);
        const place = action === "Back" ? places.back() : places.forward();
        if (place) openEditor(dock, place.path, { line: place.line, column: place.column });
      }
      // With a zip in front, closing a tab and searching act inside it. Its last tab closed, the zip itself closes.
      const zip = panel && openZips.get(panel.id);
      const tab = zip?.dock.activePanel;
      if (zip && action === "FindInPath") zip.find();
      else if (zip && tab && tab.id !== "empty" && ["CloseContent", "CloseAllEditors", "CloseAllEditorsButActive"].includes(action)) {
        closeTabs(zip.dock, tab, action === "CloseContent" ? "this" : action === "CloseAllEditors" ? "all" : "others");
      } else if (action === "FindInPath") findText();
      else if (action === "RecentFiles") latestShowRecent.current();
      else if (action === "GotoFile") searchEverywhere("files");
      else if (action === "GotoAction") searchEverywhere("actions");
      else if (action === "Brisa.MinimizeCard") toggleMinimize(panel?.group);
      else if (action === "CloseContent") panel && closeTabs(dock, panel, "this");
      else if (action === "CloseAllEditorsButActive") panel && closeTabs(dock, panel, "others");
      else if (action === "CloseAllEditors") panel && closeTabs(dock, panel, "all");
      else if (action === "EditorIncreaseFontSize") zoomIn();
      else if (action === "EditorDecreaseFontSize") zoomOut();
      else if (action === "EditorResetFontSize") resetZoom();
      else if (action === "ShowSettings") showSettings();
      else if (action === "ActivateProjectToolWindow") showFiles(dock);
      else if (action === "Brisa.ShowTasks") showTasks(dock);
      else if (action === "ActivateCommitToolWindow") showGit(dock, "changes");
      else if (action === "ActivateVersionControlToolWindow") showGit(dock, "log");
      else if (action === "CheckinProject") showGit(dock, "changes", true);
      else if (action === "SelectIn") selectOpened();
      else if (action === "Brisa.NewTerminal") openTerminal(dock);
      else if (action === "MaximizeToolWindow") toggleMaximize(dock, panel?.group);
    };
    latestAct.current = (action) => {
      const own = CARD_ACTIONS.find((it) => it === action);
      if (own) act(own);
      return !!own;
    };
    window.addEventListener("keydown", onKey, true);
    const offShift = onDoubleShift(() => api.current && visible.current && isOn("search") && searchEverywhere("all"));
    return () => {
      offProject.current();
      offShift();
      window.removeEventListener("keydown", onKey, true);
      offs.forEach((u) => u.then((off) => off()));
      clearTimeout(pending);
      clearTimeout(timer.current);
      unwatch(root);
      endRuns(root);
      // After the editors, which tell the service they closed, and the terminals, which end their runs.
      setTimeout(() => {
        stopServers(root);
        stopTypeScript(root);
        void krvClose(root);
        flushHistory(root);
      });
    };
  }, [root]);

  // The project in front tells Discord, and again when a setting changes. `api` is the dock.
  useEffect(() => {
    if (isShown) reportPresence(api.current ?? undefined, root);
  }, [root, isShown, values["discord.enabled"], values["discord.hideProject"]]);

  useEffect(() => {
    if (isShown) getCurrentWindow().setTitle(titled ?? `${baseName(root)}${temp ? " (temporary)" : ""} - Brisa`);
  }, [root, isShown, titled]);

  return (
    <ProjectContext.Provider value={project}>
      <OpenFile.Provider value={opened}>
        <IgnoredFiles.Provider value={ignoredFiles}>
          <div className="app">
            <Glow />
            <TitleBar
              {...titleBar}
              root={root}
              shown={isShown}
              onSaveAs={temp ? saveAs : undefined}
              dock={api}
              searching={!!search}
              onSearch={() => searchEverywhere("all")}
              views={isOn("views") && (
                <ViewBar
                  dock={api}
                  value={views}
                  onError={setError}
                  onChange={(next) => {
                    latestViews.current = next;
                    setViews(next);
                    project.persist();
                  }}
                />
              )}
              file={file}
              error={error}
              onDismissError={() => setError("")}
            />
            <div className="body" data-rail={values["rail.side"]}>
            <main
              className="cards"
              onPointerOverCapture={(e) => api.current && edgeHover(api.current, e.target)}
              onPointerDownCapture={(e) => api.current && edgePress(api.current, e, project.persist)}
            >
              <DockviewReact
                theme={dockTheme}
                components={components}
                defaultTabComponent={PanelTab}
                rightHeaderActionsComponent={CardActions}
                onReady={onReady}
                getTabContextMenuItems={tabItems}
                watermarkComponent={Watermark}
                defaultRenderer="always"
                disableFloatingGroups
              />
            </main>
            {values["rail.enabled"] ? <Rail dock={dockApi} root={root} /> : <BackgroundTasks />}
            </div>
            {settingsAt && (
              <SettingsModal
                page={settingsAt.page}
                asked={settingsAt.asked}
                open={settingsOpen}
                onClose={() => setSettingsOpen(false)}
                views={views}
                onViews={(next) => {
                  latestViews.current = next;
                  setViews(next);
                  project.persist();
                }}
              />
            )}
            <RecoveryDialog root={root} />
            <TrustDialog root={root} shown={isShown} />
            <FindInFiles root={root} asked={finding} onClose={() => setFinding(0)} onOpen={project.openFile} />
            {recentOpen && (
              <RecentFiles root={root} file={file} onOpen={project.openFile} onClose={() => setRecentOpen(false)} />
            )}
            {search && api.current && (
              <SearchEverywhere
                request={search}
                onClose={() => setSearch(undefined)}
                root={root}
                dock={api.current}
                file={file}
                openProjects={titleBar.openProjects}
                recent={titleBar.recent}
                onSwitchProject={titleBar.onSwitchProject}
                onOpenProject={titleBar.onOpenProject}
                onNewProject={titleBar.onNewProject}
                onSaveAs={temp ? saveAs : undefined}
                onFindInFiles={findText}
                onRecentFiles={showRecent}
                onSelectOpened={selectOpened}
              />
            )}
          </div>
        </IgnoredFiles.Provider>
      </OpenFile.Provider>
    </ProjectContext.Provider>
  );
}
