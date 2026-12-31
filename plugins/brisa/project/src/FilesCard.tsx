import { ask, message } from "@brisa/parts/dialog";
import type { IDockviewPanelProps } from "dockview-react";
import { Fragment, memo, startTransition, useContext, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { clipboardFiles, clipboardSetFiles, createPath, gitStatus, readDir, renamePath, revealPath, trashPath, type Entry, type GitStatus } from "@brisa/parts/backend";
import { isZip, zipStatus } from "@brisa/parts/archive/zip";
import { ContextMenu, type MenuAt } from "@brisa/parts/git/popups";
import { copyText, pathItems } from "@brisa/parts/copyPath";
import { chevron, fileIcon, folderIcon } from "@brisa/parts/icons";
import { baseName, closeNow, IgnoredFiles, OpenFile, shortPath, showHistory, showPage, showProblems, showRequests, showSettings, useProject } from "@brisa/parts/project";
import { renameExpanded, renameStored, renameTabs, type Renamed } from "@brisa/parts/rename";
import { previewEnabled } from "@brisa/parts/preview/enabled";
import { isPage } from "@brisa/parts/preview/pages";
import { foldersTo } from "@brisa/parts/reveal";
import { isOn } from "@brisa/parts/plugins/store";
import { marks, useProblems } from "@brisa/parts/problems/store";
import { setting, useSettings } from "@brisa/parts/settings/store";
import { flushEditors } from "@brisa/parts/temp";
import { WorkflowMark } from "@brisa/parts/WorkflowMark";
import { canRerun, canStop, isWorkflow, latestRun, projectRuns, rerunWorkflow, runWorkflow, stopWorkflow, useWorkflowRuns } from "@brisa/parts/workflows";
import { isAction } from "@brisa/parts/keymap";
import { nameOf, redraws, useMoveFiles } from "./dragMove";
import { keepStatus, lastStatus } from "./lastStatus";
import { isOpen, isDelete, onClicked, setOpen, treeMove } from "./treeKeys";
import { StatusBar } from "@brisa/parts/StatusBar";
import { renameFolder, useOnlyFolder, useSearchFolder } from "@brisa/parts/find/folder";
import { shortcut } from "@brisa/parts/keymap";
import { K, MAC } from "@brisa/parts/keys";
import { copyName } from "@brisa/parts/move";
import { shortOf } from "@brisa/parts/plugins/host/editor";
import { through } from "@brisa/parts/plugins/host/hooks";
import { pluginItems } from "@brisa/parts/plugins/host/menus";
import { RowEnd, rowIcon, useRowLook } from "@brisa/parts/plugins/host/rows";
import { opensElsewhere } from "@brisa/parts/plugins/host/cards";

/** Folders that hold installed or generated files, shown apart when git ignores them. */
const GENERATED = ["node_modules", "dist", "build", "out", "target", "coverage", "vendor", ".next", ".cache"];

/** What was cut in the tree, until it is pasted: the system clipboard has no mark for it on every OS. */
let cutPaths: string[] = [];

/** A file to show: its folders are open, and its row scrolls into view once there is one. */
type Target = { path: string; scrolled: boolean };

/** A new file or folder being named inside `folder`. */
type Creating = { folder: string; dir: boolean; from?: Pasted };

/** What gets its name typed before it is pasted or duplicated, and how it goes there. */
type Pasted = { path: string; mode: "move" | "copy" | "cut" };

export function FilesCard({ api, containerApi, params }: IDockviewPanelProps<{ asked?: number }>) {
  const { root, expanded, persist, openFile } = useProject();
  const tree = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useSearchFolder(root);
  const filterPath = filter && `${root}/${filter}`;
  const [only, setOnly] = useOnlyFolder(root);
  /** The folder in the first row: the project, or the filtered folder when only that is shown. */
  const top = only ? filterPath : root;
  const shownHere = (path: string) => !only || path.startsWith(`${top}/`);
  /** The path whose name is being typed. */
  const [renaming, setRenaming] = useState("");
  const [menu, setMenu] = useState<MenuAt>();
  const [creating, setCreating] = useState<Creating>();
  const [selected, setSelected] = useState("");
  /** Everything selected, `selected` being the one last clicked. */
  const [multi, setMulti] = useState<Set<string>>(new Set());
  const anchor = useRef("");
  const [version, setVersion] = useState(0);
  // Not drawn until known, so ignored files never flash by. At the start the last known one is close enough.
  const [status, setStatus] = useState<GitStatus | undefined>(() => (isZip(root) ? undefined : lastStatus(root)));
  const opened = useContext(OpenFile);
  const follow = useSettings().values["files.selectOpened"];
  const problems = useProblems(root);
  const withProblems = isOn("problems");
  const flagged = useMemo(() => (withProblems ? marks(root, problems.files) : new Map<string, boolean>()), [root, problems, withProblems]);
  /** Without Git nothing is colored. What it ignores still is known, to leave it out. */
  const withGit = isOn("git");
  const [target, setTarget] = useState<Target>({ path: "", scrolled: true });

  // What is no longer listed is not selected either, or the keys would act on files out of sight.
  useEffect(() => {
    if (!only) return;
    setMulti((last) => new Set([...last].filter(shownHere)));
    setSelected((last) => (shownHere(last) ? last : ""));
  }, [top]);

  // The folder is gone, deleted or in another branch: back to the whole project.
  useEffect(() => {
    if (!only) return;
    let stale = false;
    readDir(top).catch(() => !stale && setOnly(false));
    return () => void (stale = true);
  }, [top, version]);

  // Selecting from elsewhere (reveal, rename, create) leaves just that one.
  useEffect(() => {
    if (!selected || multi.has(selected)) return;
    setMulti(new Set([selected]));
    anchor.current = selected;
  }, [selected]);

  const select = (path: string, mode: "one" | "toggle" | "range" = "one") => {
    if (mode === "range" && tree.current) {
      const rows = [...tree.current.querySelectorAll<HTMLElement>("[data-path]")].map((r) => r.dataset.path!);
      const a = rows.indexOf(anchor.current || selected);
      const b = rows.indexOf(path);
      if (a >= 0 && b >= 0) {
        setMulti(new Set(rows.slice(Math.min(a, b), Math.max(a, b) + 1).filter((p) => p !== top)));
        setSelected(path);
        return;
      }
    }
    anchor.current = path;
    if (mode === "toggle") {
      // The first row holds all the others, so it is only selected on its own.
      const next = new Set([...multi].filter((p) => p !== top));
      if (next.delete(path)) setSelected([...next].pop() ?? "");
      else {
        next.add(path);
        setSelected(path);
      }
      setMulti(next);
      return;
    }
    setSelected(path);
    setMulti(new Set([path]));
  };

  const visibleRows = () => [...(tree.current?.querySelectorAll<HTMLElement>("[data-path]") ?? [])];

  // The first row has no `Node` of its own to draw it again.
  const [, redraw] = useState(0);
  const topOpen = isOpen(expanded, top, top);
  useEffect(() => {
    redraws.set(top, () => redraw((n) => n + 1));
    return () => void redraws.delete(top);
  }, [top]);
  const openTop = (open: boolean) => {
    if (open === isOpen(expanded, top, top)) return;
    setOpen(expanded, top, top, open);
    redraw((n) => n + 1);
    persist();
  };

  /** Arrows, Home, End and Enter. Whether the key was one of them. */
  const navigate = (key: string, shift: boolean) => {
    const found = visibleRows();
    const move = treeMove(found.map(({ dataset }) => ({ path: dataset.path!, dir: !!dataset.dir, open: isOpen(expanded, top, dataset.path!) })), selected, key, shift);
    if (!move) return move === null;
    if ("select" in move) {
      // A range ends below the project folder, which cannot be part of one.
      const to = move.range && move.select === top ? found[1]?.dataset.path : move.select;
      if (!to) return true;
      select(to, move.range ? "range" : "one");
      showRow(found.find((r) => r.dataset.path === to)!);
    } else if ("file" in move) {
      if (!isZip(root) && move.file === `${root}/brisa.json`) showSettings("project");
      else openFile(move.file);
    } else {
      const folder = "open" in move ? move.open : move.close;
      setOpen(expanded, top, folder, "open" in move);
      select(folder);
      redraws.get(folder)?.();
      persist();
    }
    return true;
  };

  const mover = useMoveFiles({
    root,
    top,
    expanded,
    persist,
    containerApi,
    tree,
    selection: multi,
    select: (paths) => {
      setMulti(new Set(paths));
      setSelected(paths[paths.length - 1] ?? "");
    },
  });

  const reveal = (path: string) => {
    const folders = foldersTo(root, path);
    if (!folders) return;
    const closed = folders.filter((folder) => !expanded.has(folder));
    closed.forEach((folder) => expanded.add(folder));
    if (closed.length) persist();
    if (shownHere(path)) openTop(true);
    setSelected(path);
    setTarget({ path, scrolled: false });
  };

  useEffect(() => {
    if (follow && shownHere(opened.path)) reveal(opened.path);
  }, [opened.path, follow, top]);

  // Select Opened File, which may have just added this card. An old request is not repeated.
  useEffect(() => {
    if (Date.now() - opened.asked > 1000) return;
    // Asked for by hand, so a file outside the only folder shown brings the whole project back.
    if (opened.path.startsWith(`${root}/`) && !shownHere(opened.path)) {
      setOpen(expanded, root, root, true);
      persist();
      setOnly(false);
    }
    reveal(opened.path);
    tree.current?.focus();
  }, [opened.asked]);

  // Show Project: the keys go to the tree. A request saved with the layout is not repeated.
  useEffect(() => {
    if (Date.now() - (params.asked ?? 0) > 1000) return;
    // A card that is just coming to the front is still hidden, where focus does not stick.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        tree.current?.focus();
        const paths = visibleRows().map((row) => row.dataset.path!);
        if (!paths.includes(selected) && paths.length) select(paths.includes(opened.path) ? opened.path : paths[1] ?? paths[0]);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [params.asked]);

  // A hidden card cannot scroll, so it does when shown.
  useEffect(() => {
    const shown = api.onDidVisibilityChange(({ isVisible }) => {
      if (isVisible) setTarget((last) => (last.scrolled ? last : { ...last }));
    });
    return () => shown.dispose();
  }, [api]);

  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener("brisa:fs", refresh);
    return () => window.removeEventListener("brisa:fs", refresh);
  }, []);

  useEffect(() => {
    // The same answer keeps the same object, so the rows are not drawn again for a change that did not touch git.
    const same = (a: GitStatus, b: GitStatus) => {
      const keys = Object.keys(b);
      return keys.length === Object.keys(a).length && keys.every((k) => a[k] === b[k]);
    };
    const show = (next: GitStatus) => setStatus((last) => (last && same(last, next) ? last : next));
    const set = (next: GitStatus) => {
      if (!isZip(root)) keepStatus(root, next);
      show(next);
    };
    (isZip(root) ? zipStatus(root) : gitStatus(root)).then((found) => set(withGit || isZip(root) ? found ?? {} : Object.fromEntries(Object.entries(found ?? {}).filter(([, state]) => state === "ignored"))), () => show({}));
  }, [root, version, withGit]);

  /** In a zip every change is in memory and can be undone, so there is no Trash and nothing to ask. */
  const inZip = isZip(root);

  /** The folders from the project to the one shown, whose look it takes on. */
  const above = only ? filter.split("/").map((_, i, names) => `${root}/${names.slice(0, i + 1).join("/")}`) : [];
  const topIgnored = above.some((path) => status?.[path] === "ignored");
  const topExcluded = above.some((path) => baseName(path) === "node_modules" || (topIgnored && GENERATED.includes(baseName(path))));

  const remove = async (entries: Entry[]) => {
    // Inside a folder that goes too, an item needs no mention of its own.
    const top = entries.filter((e) => !entries.some((o) => o !== e && e.path.startsWith(`${o.path}/`)));
    if (!top.length) return;
    const [first] = top;
    let text: string;
    if (top.length > 1) {
      text = `Move these ${top.length} items to the Trash?\n\n${top.slice(0, 8).map((e) => e.name + (e.dir ? "/" : "")).join("\n")}${top.length > 8 ? `\n…and ${top.length - 8} more` : ""}`;
    } else if (first.dir) {
      const count = await readDir(first.path).then((c) => c.length, () => 0);
      text = `Move the folder ${first.name} and everything in it (${count} ${count === 1 ? "item" : "items"} at the top level) to the Trash?`;
    } else {
      text = `Move ${first.name} to the Trash?`;
    }
    const sure = inZip || await ask(text, { title: "Delete", kind: "warning", okLabel: "Move to Trash" });
    if (!sure) return;
    for (const { name, path } of top) {
      try {
        await through(root, "files.trash", async () => void (await trashPath(root, path)), shortOf(root, path));
      } catch (e) {
        await message(String(e), { title: `Could not delete ${name}`, kind: "error" });
        break;
      }
      // Its editors close with it.
      const gone = containerApi.panels.filter(({ params }) => params?.path === path || params?.path?.startsWith(`${path}/`));
      for (const panel of gone) localStorage.removeItem(`brisa.draft:${panel.params?.path}`);
      closeNow(containerApi, gone);
    }
    setMulti(new Set());
    setSelected("");
    window.dispatchEvent(new CustomEvent("brisa:fs", { detail: root }));
  };

  /** `name` is null when cancelled. */
  const rename = async (path: string, name: string | null, refocus: boolean) => {
    setRenaming("");
    if (refocus) tree.current?.focus();
    if (name === null || name === baseName(path)) return;
    let to: string;
    try {
      await flushEditors(root, path);
      to = path;
      const target = `${path.slice(0, path.lastIndexOf("/"))}/${name}`;
      await through(root, "files.rename", async () => void (to = await renamePath(root, path, name)), shortOf(root, path), shortOf(root, target));
    } catch (e) {
      await message(String(e), { title: `Could not rename ${baseName(path)}`, kind: "error" });
      return;
    }
    // Before the new tabs and rows, which read these.
    renameStored(path, to);
    renameFolder(path, to);
    renameExpanded(expanded, path, to);
    renameTabs(containerApi, path, to);
    window.dispatchEvent(new CustomEvent<Renamed>("brisa:renamed", { detail: { root, from: path, to } }));
    setSelected(to);
    persist();
    window.dispatchEvent(new CustomEvent("brisa:fs", { detail: root }));
  };

  const startCreating = (folder: string, dir: boolean, from?: Pasted) => {
    if (folder === top) openTop(true);
    else if (folder !== root && !expanded.has(folder)) {
      expanded.add(folder);
      persist();
    }
    setRenaming("");
    setCreating({ folder, dir, from });
  };

  /** `name` is null when cancelled. */
  const create = async (name: string | null) => {
    const made = creating;
    setCreating(undefined);
    tree.current?.focus();
    if (!made || name === null) return;
    if (made.from) {
      const { path, mode } = made.from;
      if (mode !== "copy") forgetCut();
      return mover.run([path], made.folder, mode, name);
    }
    try {
      const path = await createPath(root, made.folder, name, made.dir);
      setSelected(path);
      window.dispatchEvent(new CustomEvent("brisa:fs", { detail: root }));
      if (!made.dir) openFile(path);
    } catch (e) {
      await message(String(e), { title: `Could not create ${name}`, kind: "error" });
    }
  };

  /** Shows a row with the name of what is pasted into `folder`, to edit before it is done. */
  const startPasting = async (from: Pasted, folder: string) => {
    const parent = from.path.slice(0, -nameOf(from.path).length - 1);
    const dir = await readDir(parent).then((all) => !!all.find((e) => e.name === nameOf(from.path))?.dir, () => false);
    startCreating(folder, dir, from);
  };

  /** Next to the clicked row, or in the project folder. "Paste" is off when no files were copied. */
  const clipItems = (folder: string, picked: string[]) => [
    ...(picked.length
      ? [{ label: "Cut", hint: K("⌘X"), run: () => void toClipboard(true, picked) }, { label: "Copy", hint: K("⌘C"), run: () => void toClipboard(false, picked) }]
      : []),
    { label: "Paste", hint: K("⌘V"), run: () => void paste(folder) },
    "separator" as const,
  ];
  const showMenu = (at: MenuAt) => {
    setMenu(at);
    clipboardFiles().then(({ paths }) => {
      if (paths.length) return;
      const items = at.items.map((it) => (typeof it === "object" && "label" in it && it.label === "Paste" ? { ...it, disabled: true } : it));
      setMenu((now) => (now === at ? { ...at, items } : now));
    }, () => {});
  };

  const closeMenu = () => {
    setMenu(undefined);
    // The keys go on with the row, unless the focus went elsewhere, as to a page in the preview.
    if (document.activeElement?.closest(".menu")) tree.current?.focus({ preventScroll: true });
  };

  /** Right click on empty space acts on the project folder. */
  const openRootMenu = (x: number, y: number) => {
    setSelected("");
    setMulti(new Set());
    showMenu({
      x,
      y,
      items: [
        { label: "New File…", run: () => startCreating(top, false) },
        ...(inZip || !isOn("http") ? [] : [{ label: "New Request File…", run: () => showRequests(containerApi, top) }]),
        { label: "New Folder…", run: () => startCreating(top, true) },
        "separator",
        ...clipItems(top, []),
        { label: inZip ? "Copy Path of the Zip" : "Copy Path", run: () => copyText(top) },
        { label: "Reveal in File Manager", run: () => void revealPath(top) },
        ...(only
          ? ["separator" as const, { label: "Show the Whole Project", run: () => setOnly(false) }, { label: "Clear Folder Filter", run: () => setFilter("") }]
          : []),
        ...pluginItems(root, "project", shortOf(root, top)),
      ],
    });
  };

  const openMenu = (entry: Entry, x: number, y: number) => {
    const many = multi.has(entry.path) && multi.size > 1;
    setSelected(entry.path);
    const where = entry.dir ? entry.path : entry.path.slice(0, entry.path.lastIndexOf("/"));
    const fresh = [
      { label: "New File…", run: () => startCreating(where, false) },
        ...(inZip || !isOn("http") ? [] : [{ label: "New Request File…", run: () => showRequests(containerApi, where) }]),
      { label: "New Folder…", run: () => startCreating(where, true) },
      "separator" as const,
      ...clipItems(where, many ? [...multi] : [entry.path]),
    ];
    const paths = [
      "separator" as const,
      { label: "Duplicate…", run: () => void startPasting({ path: entry.path, mode: "copy" }, entry.path.slice(0, entry.path.lastIndexOf("/"))) },
      ...pathItems(root, entry.path),
      ...(inZip ? [] : [{ label: "Reveal in File Manager", run: () => void revealPath(entry.path) }]),
    ];
    const filtering = entry.path === filterPath;
    const limit = filtering
      ? { label: "Clear Folder Filter", run: () => setFilter("") }
      : { label: "Filter from Here", run: () => setFilter(entry.path.slice(root.length + 1)) };
    // A zip has no tab bar of its own for the button.
    const onlyThis = inZip && filtering ? [{ label: "Show Only This Folder", run: () => setOnly(true) }] : [];
    const history = { label: "Show History", run: () => showHistory(containerApi, entry.path) };
    const trash = {
      label: inZip ? "Delete" : "Move to Trash…",
      run: () => {
        const rows = [...(tree.current?.querySelectorAll<HTMLElement>("[data-path]") ?? [])];
        const picked = many
          ? [...multi].flatMap((path) => {
              const row = rows.find((r) => r.dataset.path === path);
              return row && path !== top && path !== root ? [{ name: baseName(path), path, dir: !!row.dataset.dir }] : [];
            })
          : [entry];
        void remove(picked);
      },
    };
    const change = [{ label: "Rename…", hint: shortcut("RenameElement"), run: () => setRenaming(entry.path) }, trash];
    const latest = latestRun(projectRuns(root), entry.name);
    const run = { label: "Run Workflow", run: () => void runWorkflow(containerApi, root, entry.path) };
    const again = {
      label: "Rerun Workflow",
      disabled: !latest || !canRerun(root, latest),
      run: () => latest && void rerunWorkflow(root, latest.card),
    };
    const stop = { label: "Stop Workflow", disabled: !latest || !canStop(latest), run: () => latest && void stopWorkflow(root, latest.card) };
    const text = { label: "Open as Text", run: () => openFile(entry.path) };
    const first = opensElsewhere(root, entry.path)
      ? [{ label: "Open as Text", run: () => openFile(entry.path, { line: 1, column: 0 }) }, "separator" as const]
      : isWorkflow(root, entry.path)
      ? [run, again, stop, "separator" as const]
      : !inZip && entry.path === `${root}/brisa.json`
      ? [text, "separator" as const]
      : isPage(entry.name) && !inZip && previewEnabled(root)
      ? [{ label: "Open in Preview", run: () => showPage(containerApi, entry.path.slice(root.length + 1)) }, "separator" as const]
      : [];
    const own = entry.dir ? [...fresh, ...change, "separator" as const, limit, ...onlyThis, ...paths] : [...fresh, ...first, ...(inZip || !isOn("log") ? [] : [history, "separator" as const]), ...change, ...paths];
    showMenu({ x, y, items: [...own, ...pluginItems(root, "project", shortOf(root, entry.path))] });
  };

  // Copied files get a tinted background, cut ones also dimmed, until pasted or replaced by another copy.
  const [marked, setMarked] = useState<{ paths: string[]; cut: boolean }>({ paths: [], cut: false });
  useEffect(() => {
    for (const r of tree.current?.querySelectorAll<HTMLElement>("[data-path]") ?? []) {
      const on = marked.paths.some((c) => r.dataset.path === c || r.dataset.path!.startsWith(`${c}/`));
      r.classList.toggle("copied", on);
      r.classList.toggle("cut", on && marked.cut);
    }
  }, [marked, version, selected, multi, opened.path, creating]);

  // Copying something else, in another app, ends what the tree remembers as copied or cut.
  useEffect(() => {
    const check = async () => {
      if (!cutPaths.length && !marked.paths.length) return;
      try {
        const clip = await clipboardFiles();
        const same = clip.paths.length === marked.paths.length && marked.paths.every((p) => clip.paths.includes(p));
        if (!same) {
          cutPaths = [];
          setMarked({ paths: [], cut: false });
        }
      } catch { /* keep what is marked */ }
    };
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [marked]);

  /** Where a paste or drop goes: a folder itself, a file's folder, else the project folder. */
  const folderOf = (path: string) => {
    if (!path) return top;
    const row = [...(tree.current?.querySelectorAll<HTMLElement>("[data-path]") ?? [])].find((r) => r.dataset.path === path);
    return row?.dataset.dir ? path : path.slice(0, path.lastIndexOf("/"));
  };

  /** Cmd/Ctrl+C and X put the selection on the system clipboard; X also remembers it as cut. */
  const toClipboard = async (cut: boolean, picked = multi.has(selected) ? [...multi] : [selected]) => {
    const paths = picked.filter((p) => p && p !== root && p !== top);
    if (!paths.length) return;
    try {
      await clipboardSetFiles(paths, cut);
      cutPaths = cut ? paths : [];
      setMarked({ paths, cut });
    } catch (e) {
      await message(String(e), { title: "Could not copy to the clipboard", kind: "error" });
    }
  };

  /** Cmd/Ctrl+V pastes the files on the system clipboard, from the tree or any other app. */
  const paste = async (folder = folderOf(selected)) => {
    let clip;
    try {
      clip = await clipboardFiles();
    } catch (e) {
      await message(String(e), { title: "Could not read the clipboard", kind: "error" });
      return;
    }
    if (!clip.paths.length) return;
    // A folder that is still selected after copying it: next to it, as it cannot go into itself.
    if (clip.paths.includes(folder)) folder = folder.slice(0, folder.lastIndexOf("/"));
    const ours = cutPaths.length === clip.paths.length && cutPaths.every((p) => clip.paths.includes(p));
    const inProject = clip.paths.every((p) => p.startsWith(`${root}/`));
    const mode = !(ours || clip.cut) ? "copy" : inProject ? "move" : "cut";
    // One gets its name typed first. Several keep theirs.
    if (clip.paths.length === 1) return startPasting({ path: clip.paths[0], mode }, folder);
    if (mode !== "copy") forgetCut();
    await mover.run(clip.paths, folder, mode);
  };
  const forgetCut = () => {
    cutPaths = [];
    setMarked({ paths: [], cut: false });
  };

  // Files dragged in from the file manager are copied into the folder under the pointer.
  const dropRun = useRef(mover.run);
  dropRun.current = mover.run;
  useEffect(() => {
    let off = () => {};
    let gone = false;
    const target = (pos: { x: number; y: number }) => {
      const el = tree.current;
      const dpr = window.devicePixelRatio || 1;
      const at = document.elementFromPoint(pos.x / dpr, pos.y / dpr);
      if (!el || !at || !el.contains(at)) return "";
      const row = at.closest<HTMLElement>("[data-path]");
      if (!row) return top;
      return row.dataset.dir ? row.dataset.path! : row.dataset.path!.slice(0, row.dataset.path!.lastIndexOf("/"));
    };
    const paint = (folder: string) => {
      for (const r of tree.current?.querySelectorAll<HTMLElement>("[data-path]") ?? []) {
        r.classList.toggle("drop-into", !!folder && r.dataset.path === folder);
      }
    };
    void getCurrentWebview()
      .onDragDropEvent((e) => {
        const p = e.payload;
        if (p.type === "leave") return paint("");
        const folder = target(p.position);
        paint(p.type === "drop" ? "" : folder);
        if (p.type === "drop" && folder && p.paths.length) void dropRun.current(p.paths, folder, "copy");
      })
      .then((fn) => (gone ? fn() : (off = fn)))
      .catch(() => {});
    return () => {
      gone = true;
      off();
    };
  }, [root, top]);

  // The pointer decides where keys go: opening a file moves focus to its editor, but the tree keeps its shortcuts while hovered.
  const hovered = useRef(false);
  /** The last click was in the tree, so what is on the keyboard is about its files, even once an opened file took the focus. */
  const clicked = useRef(false);
  const keys = useRef<(e: KeyboardEvent | React.KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (e.defaultPrevented) return;
    // Only with the focus in the tree: with the pointer over it, an editor keeps its arrows.
    if (e.target === tree.current && !e.metaKey && !e.ctrlKey && !e.altKey && navigate(e.key, e.shiftKey)) {
      e.preventDefault();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
      if (inZip) return;
      e.preventDefault();
      void mover.undo();
      return;
    }
    const cmd = (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && !renaming;
    const letter = e.key.toLowerCase();
    if (cmd && (letter === "c" || letter === "x") && selected) {
      e.preventDefault();
      closeMenu();
      void toClipboard(letter === "x");
      return;
    }
    if (cmd && letter === "v") {
      e.preventDefault();
      closeMenu();
      void paste();
      return;
    }
    if (isDelete(e) && !renaming && selected) {
      e.preventDefault();
      closeMenu();
      const paths = multi.has(selected) ? [...multi] : [selected];
      const rows = [...(tree.current?.querySelectorAll<HTMLElement>("[data-path]") ?? [])];
      const entries = paths.flatMap((path) => {
        const row = rows.find((r) => r.dataset.path === path);
        return row && path !== top ? [{ name: baseName(path), path, dir: !!row.dataset.dir }] : [];
      });
      void remove(entries);
      return;
    }
    if (!isAction("nativeEvent" in e ? e.nativeEvent : e, "RenameElement") || !selected || selected === top) return;
    e.preventDefault();
    setRenaming(selected);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (["Control", "Meta", "Shift", "Alt"].includes(e.key)) return;
      const ours = onClicked(e, MAC);
      // Typing in the editor makes it the place the keys are about again.
      if (t.closest?.(".cm-editor") && !ours) clicked.current = false;
      if (!hovered.current || tree.current?.contains(t)) return;
      // Real text fields (rename, search, settings) keep their keys; the editor does not count.
      if (t.closest?.("input, textarea, select") && !t.closest(".cm-editor")) return;
      // In an editor these keys are about its text, unless the last click was on a file.
      if (t.closest?.(".cm-editor") && !(clicked.current && ours) && (e.metaKey || e.ctrlKey || ["Delete", "Backspace"].includes(e.key))) return;
      keys.current(e);
    };
    const onPress = (e: Event) => {
      const t = e.target as HTMLElement;
      if (!t.closest?.(".menu")) clicked.current = !!tree.current?.contains(t);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPress, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPress, true);
    };
  }, []);

  // Rows are memoized, so the callbacks they get must keep their identity between renders.
  const latest = useRef({ openMenu, rename, create, select });
  latest.current = { openMenu, rename, create, select };
  const stable = useMemo(() => ({
    onMenu: (entry: Entry, x: number, y: number) => latest.current.openMenu(entry, x, y),
    onRename: (path: string, name: string | null, refocus: boolean) => latest.current.rename(path, name, refocus),
    onCreate: (name: string | null) => latest.current.create(name),
    onSelect: (path: string, mode: "one" | "toggle" | "range") => latest.current.select(path, mode),
    onSettings: () => showSettings("project"),
  }), []);

  return (
    <div className="files">
    <div
      ref={tree}
      className="tree"
      tabIndex={-1}
      onContextMenu={(e) => {
        e.preventDefault();
        openRootMenu(e.clientX, e.clientY);
      }}
      onPointerDown={mover.pointerDown}
      onMouseEnter={() => (hovered.current = true)}
      onMouseLeave={() => (hovered.current = false)}
      onKeyDown={(e) => keys.current(e)}
    >
      <div
        className={selected === top || multi.has(top) ? "row selected" : "row"}
        data-path={top}
        data-dir="1"
        style={{ paddingLeft: "calc(4px * var(--ui-scale))" }}
        onClick={(e) => {
          if (e.shiftKey || e.metaKey || e.ctrlKey) return;
          select(top);
          openTop(true);
        }}
      >
        <span
          className="chevron"
          onClick={(e) => {
            e.stopPropagation();
            select(top);
            openTop(!topOpen);
          }}
        >
          {chevron(topOpen)}
        </span>
        {inZip && !only ? fileIcon(root) : folderIcon(false)}
        <strong>{baseName(top)}</strong>
        {only
          ? <span className="hint" title={top}>{`${baseName(root)}/${filter}`}</span>
          : !inZip && <span className="hint">{shortPath(root)}</span>}
      </div>
      {status && topOpen && <Folder
        key={top}
        path={top}
        depth={1}
        status={status}
        ignored={topIgnored}
        excluded={topExcluded}
        selected={selected}
        multi={multi}
        opened={opened.path}
        target={target}
        onSelect={stable.onSelect}
        onMenu={stable.onMenu}
        renaming={renaming}
        onRename={stable.onRename}
        creating={creating}
        onCreate={stable.onCreate}
        onSettings={stable.onSettings}
        flagged={flagged}
        filter={only ? "" : filterPath}
      />}
      {menu && <ContextMenu at={menu} onClose={closeMenu} />}
      {mover.ui}
    </div>
    <StatusBar root={root} dock={containerApi} onProblems={() => showProblems(containerApi)} />
    </div>
  );
}

type Props = {
  path: string;
  /** The folder the searches and tasks are limited to ("" for none). */
  filter: string;
  depth: number;
  status: GitStatus;
  /** Inside an ignored folder. */
  ignored: boolean;
  /** Inside a build or dependency folder. */
  excluded: boolean;
  selected: string;
  /** Everything selected, `selected` included. */
  multi: Set<string>;
  /** The file of the editor in front. */
  opened: string;
  target: Target;
  onSelect: (path: string, mode: "one" | "toggle" | "range") => void;
  onMenu: (entry: Entry, x: number, y: number) => void;
  renaming: string;
  onRename: (path: string, name: string | null, refocus: boolean) => void;
  creating?: Creating;
  onCreate: (name: string | null) => void;
  /** The project's brisa.json opens as Settings > Project. */
  onSettings: () => void;
  /** Paths with errors (true) or only warnings (false), folders included. */
  flagged: Map<string, boolean>;
};

function Folder(props: Props) {
  const [entries, setEntries] = useState<Entry[]>([]);
  // Each folder lists itself again when files change, so the rows below it are not drawn again with it.
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener("brisa:fs", refresh);
    return () => window.removeEventListener("brisa:fs", refresh);
  }, []);

  useEffect(() => {
    // A listing that did not change keeps its objects, so none of the rows are drawn again.
    const keep = (next: Entry[]) =>
      setEntries((last) => (last.length === next.length && last.every((e, i) => e.path === next[i].path && e.dir === next[i].dir) ? last : next));
    readDir(props.path).then(keep, () => keep([]));
  }, [props.path, version]);

  const all = useContext(IgnoredFiles).shown;
  // An ignored file that was asked for is listed, with the folders to it.
  const wanted = (path: string) => props.target.path === path || props.target.path.startsWith(`${path}/`);
  const shown = all ? entries : entries.filter((entry) => props.status[entry.path] !== "ignored" || wanted(entry.path));

  // A big folder shows its first rows at once, and the rest without holding up the window.
  const [whole, setWhole] = useState(false);
  const long = shown.length > FIRST;
  useEffect(() => {
    if (long && !whole) startTransition(() => setWhole(true));
  }, [long, whole]);
  const listed = long && !whole ? shown.slice(0, FIRST) : shown;

  const adding = props.creating?.folder === props.path ? props.creating : undefined;
  // A duplicate is named right under its original.
  const beside = !!adding?.from && listed.some((e) => e.path === adding.from!.path);
  const [typed, setTyped] = useState("");
  const first = adding?.from ? nameOf(adding.from.path) : "";
  useEffect(() => setTyped(first), [adding]);
  const pad = `calc(${4 + props.depth * 14}px * var(--ui-scale))`;
  const form = adding && (
    <div className={adding.from ? "naming" : undefined}>
      <div className="row" style={{ paddingLeft: pad }}>
        <span className="chevron" />
        {adding.dir ? folderIcon(false) : fileIcon(typed)}
        <NameInput
          entry={{ name: first, path: "", dir: adding.dir } as Entry}
          label={adding.from ? `Name for the pasted ${first}` : adding.dir ? "New folder name" : "New file name"}
          onType={setTyped}
          onDone={(name) => props.onCreate(name)}
        />
      </div>
      {adding.from && (
        <div className="naming-hint" style={{ marginLeft: pad }}>
          <PasteHint from={adding.from} folder={props.path} name={typed.trim()} taken={new Set(entries.map((e) => e.name))} />
        </div>
      )}
    </div>
  );
  return (
    <>
      {adding && !beside && form}
      {listed.map((entry) => (
        <Fragment key={entry.path}>
          <Node entry={entry} {...props} />
          {beside && entry.path === adding?.from?.path && form}
        </Fragment>
      ))}
    </>
  );
}

/** Under the name being typed: what is pasted, or what happens when the name is taken. */
function PasteHint({ from, folder, name, taken }: { from: Pasted; folder: string; name: string; taken: Set<string> }) {
  const { root } = useProject();
  const original = from.path.startsWith(`${root}/`) ? from.path.slice(root.length + 1) : from.path;
  if (!name || !taken.has(name)) return <>{from.mode === "copy" ? "Copy of" : "Moving from"} {original}</>;
  if (from.path === `${folder}/${name}` && from.mode === "move") return <>Already here, type another name</>;
  return from.path === `${folder}/${name}`
    ? <>Name taken, Enter saves <b>{copyName(name, taken)}</b></>
    : <>Name taken, Enter asks what to do</>;
}

/** Rows of a big folder drawn first: more than fit on a screen. */
const FIRST = 120;

/** Whether `path` is this row or lies inside it, when it is a folder. */
const within = (row: string, path: string) => path === row || path.startsWith(`${row}/`);

/**
 * A row is drawn again only when something about it changed. Without this every row of a big tree was drawn
 * again each time the file in front changed, which is on every view switch (seconds with thousands of rows).
 * The selected, opened and wanted paths matter to a row (and the folders above it) only when they touch it.
 */
function sameRow(a: Props & { entry: Entry }, b: Props & { entry: Entry }) {
  const path = a.entry.path;
  const touches = (x: string, y: string) => x !== y && (within(path, x) || within(path, y));
  if (touches(a.opened, b.opened) || touches(a.selected, b.selected) || touches(a.renaming, b.renaming)) return false;
  if (touches(a.target.path, b.target.path) || (within(path, b.target.path) && a.target !== b.target)) return false;
  if (a.creating !== b.creating && (within(path, a.creating?.folder ?? "\0") || within(path, b.creating?.folder ?? "\0"))) return false;
  if (a.multi !== b.multi && !sameSelection(path, a.multi, b.multi)) return false;
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((key) => IGNORE.has(key) || (a as never)[key] === (b as never)[key]);
}

/** Whether the same rows are selected at `path` and below it: a folder passes the selection on to its rows. */
const sameSelection = (path: string, a: Set<string>, b: Set<string>) =>
  [...a].every((p) => b.has(p) || !within(path, p)) && [...b].every((p) => a.has(p) || !within(path, p));

const IGNORE = new Set(["opened", "selected", "multi", "target", "creating", "renaming"]);

const Node = memo(function Node({ entry, ...props }: Props & { entry: Entry }) {
  const { expanded, persist, openFile, root } = useProject();
  const look = useRowLook(root, "project")(shortOf(root, entry.path), entry.name, entry.dir ? "folder" : "file");
  // Read on each draw, as showing a file opens folders from outside.
  const open = expanded.has(entry.path);
  const [, redraw] = useState(0);
  const row = useRef<HTMLDivElement>(null);
  const ignored = props.ignored || props.status[entry.path] === "ignored";
  const excluded = props.excluded ||
    (entry.dir && GENERATED.includes(entry.name) && (ignored || entry.name === "node_modules"));
  const status = ignored || excluded ? "ignored" : props.status[entry.path];

  // The folders drawn by a drag that opens them from outside.
  useEffect(() => {
    if (!entry.dir) return;
    redraws.set(entry.path, () => redraw((n) => n + 1));
    return () => void redraws.delete(entry.path);
  }, [entry.path, entry.dir]);

  const click = (e: ReactMouseEvent) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) return props.onSelect(entry.path, e.shiftKey ? "range" : "toggle");
    props.onSelect(entry.path, "one");
    if (!entry.dir && !isZip(root) && entry.path === `${root}/brisa.json`) return props.onSettings();
    if (!entry.dir) return openFile(entry.path, undefined, setting("editor.previewTabs"));
    // Selecting a folder only opens it; the chevron toggles.
    if (open) return;
    expanded.add(entry.path);
    redraw((n) => n + 1);
    persist();
  };

  const toggle = (e: ReactMouseEvent) => {
    e.stopPropagation();
    props.onSelect(entry.path, "one");
    if (open) expanded.delete(entry.path);
    else expanded.add(entry.path);
    redraw((n) => n + 1);
    persist();
  };

  const { target } = props;
  useEffect(() => {
    if (target.scrolled || target.path !== entry.path) return;
    // After the folders above have listed their files.
    const timer = setTimeout(() => (target.scrolled = scrollToRow(row.current!)), 60);
    return () => clearTimeout(timer);
  }, [target]);

  const flag = props.flagged.get(entry.path);
  const classes = ["row", status, excluded && "excluded", (props.selected === entry.path || props.multi.has(entry.path)) && "selected", props.opened === entry.path && "opened", entry.dir && props.filter === entry.path && "filtered", props.filter && props.filter !== entry.path && within(props.filter, entry.path) && "in-filter"];

  if (look?.hidden) return null;
  return (
    <>
      <div
        ref={row}
        className={classes.filter(Boolean).join(" ")}
        style={{ paddingLeft: `calc(${4 + props.depth * 14}px * var(--ui-scale))` }}
        data-path={entry.path}
        data-dir={entry.dir ? "1" : undefined}
        onClick={click}
        onDoubleClick={() => !entry.dir && openFile(entry.path)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          props.onMenu(entry, e.clientX, e.clientY);
        }}
      >
        <span className="chevron" onClick={entry.dir ? toggle : undefined}>{entry.dir && chevron(open)}</span>
        {rowIcon(look, entry.dir ? folderIcon(excluded) : isWorkflow(root, entry.path) ? <WorkflowIcon root={root} name={entry.name} /> : fileIcon(entry.name))}
        {props.renaming === entry.path
          ? <NameInput entry={entry} onDone={(name, refocus) => props.onRename(entry.path, name, refocus)} />
          : <span className="name" style={look?.style} data-problem={flag === undefined ? undefined : flag ? "error" : "warning"}>{look?.label ?? entry.name}</span>}
        <RowEnd look={look} />
      </div>
      {entry.dir && open && <Folder {...props} ignored={ignored} excluded={excluded} path={entry.path} depth={props.depth + 1} />}
    </>
  );
}, sameRow);

/** Only workflow files follow the runs: a row of any other file would otherwise listen to every change in them. */
function WorkflowIcon({ root, name }: { root: string; name: string }) {
  const run = latestRun(useWorkflowRuns(root), name) ?? null;
  return <WorkflowMark run={run} />;
}

/** Scrolls just enough to see a row. */
function showRow(row: HTMLElement) {
  const tree = row.closest(".tree")!;
  const box = tree.getBoundingClientRect();
  const { top, bottom } = row.getBoundingClientRect();
  if (top < box.top) tree.scrollTop -= box.top - top;
  else if (bottom > box.bottom) tree.scrollTop += bottom - box.bottom;
}

/** Centers a row that is out of sight. False while the tree is not on screen. */
function scrollToRow(row: HTMLElement) {
  const tree = row.closest(".tree")!;
  const box = tree.getBoundingClientRect();
  if (!box.height) return false;
  const { top, bottom, height } = row.getBoundingClientRect();
  if (top < box.top || bottom > box.bottom) tree.scrollTop += top - box.top - (box.height - height) / 2;
  return true;
}

/** The name, edited in its row. Enter renames; Escape or clicking elsewhere does not. */
function NameInput({ entry, label, onType, onDone }: { entry: Entry; label?: string; onType?: (name: string) => void; onDone: (name: string | null, refocus: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (name: string | null, refocus: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(name, refocus);
  };

  useEffect(() => {
    // As in WebStorm, the extension is left out of the selection.
    const dot = entry.dir ? -1 : entry.name.lastIndexOf(".");
    input.current!.focus();
    input.current!.setSelectionRange(0, dot > 0 ? dot : entry.name.length);
  }, []);

  return (
    <input
      ref={input}
      className="rename"
      aria-label={label ?? `New name for ${entry.name}`}
      defaultValue={entry.name}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      onChange={(e) => onType?.(e.currentTarget.value)}
      onBlur={() => finish(null, false)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") {
          // Or the same press also answers a question that opens because of it.
          e.preventDefault();
          finish(e.currentTarget.value.trim() || null, true);
        } else if (e.key === "Escape") finish(null, true);
      }}
    />
  );
}
