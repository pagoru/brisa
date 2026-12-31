/** A zip in a card: the project tree at the left, editor tabs at the right, and its changes kept in memory until saved. */
import { save as pickFile } from "@tauri-apps/plugin-dialog";
import { DockviewReact, type DockviewApi, type DockviewPanelApi, type DockviewTheme } from "dockview-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { listFiles, readDir } from "../backend";
import { FindInFiles } from "../find/FindInFiles";
import { changed } from "../git/repo";
import { useSplit } from "../git/Splitter";
import { redoIcon, undoIcon } from "../icons";
import { K, isMod } from "../keys";
import { PanelTab } from "../PanelTab";
import { ownCard } from "../plugins/host/window";
import { baseName, keepEditor, openEditor, OpenFile, ProjectContext, useProject, type Project } from "../project";
import { renameTabs } from "../rename";
import { useSettings } from "../settings/store";
import { tabMenu } from "../tabs";
import { flushEditors } from "../temp";
import { onZipChanged, openZips, zipClose, zipOpen, zipRedo, zipSave, zipState, zipUndo, type ZipState } from "./zip";
import "./archive.css";

const FilesCard = ownCard("files");
const components = { editor: ownCard("editor"), empty: () => <div className="center">Pick a file in the zip</div> };

/** The folders to open at first: down the chain for as long as there is only one thing to see. */
async function lone(folder: string): Promise<string[]> {
  const [only, ...rest] = await readDir(folder);
  return only?.dir && !rest.length ? [only.path, ...(await lone(only.path))] : [];
}

export function ZipCard({ path, api }: { path: string; api: DockviewPanelApi }) {
  const outer = useProject();
  const [error, setError] = useState("");
  const [failure, setFailure] = useState("");
  const [ready, setReady] = useState(false);
  const [dock, setDock] = useState<DockviewApi>();
  const inner = useRef<DockviewApi>(undefined);
  const [file, setFile] = useState("");
  const [state, setState] = useState<ZipState>({ undo: null, redo: null, changes: 0, files: 0, size: 0 });
  const { width, splitter } = useSplit("brisa.zipTree", 230, 140, 480);
  const [finding, setFinding] = useState(0);
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const expanded = useRef(new Set<string>());
  const card = useRef<HTMLDivElement>(null);

  // A zip that cannot be read says why.
  useEffect(() => {
    let gone = false;
    const opened = zipOpen(path).then(() => true, (e) => (setError(String(e)), false));
    void opened.then(async (was) => {
      if (!was) return;
      for (const folder of await lone(path).catch(() => [])) expanded.current.add(folder);
      if (!gone) setReady(true);
    });
    return () => {
      gone = true;
      // After its editors, which write what was just typed.
      void opened.then((was) => was && setTimeout(() => void zipClose(path), 500));
    };
  }, [path]);

  useEffect(() => {
    if (!dock) return;
    const entry = { dock, find: (replace: boolean) => (setReplacing(replace), setFinding(Date.now())) };
    openZips.set(path, entry);
    const refresh = () =>
      void zipState(path).then((next) => {
        setState(next);
        api.setTitle(next.changes ? `${baseName(path)} •` : baseName(path));
      }, () => {});
    refresh();
    // Another program may have written the zip: asking for its state notices.
    const onFiles = (e: Event) => (e as CustomEvent).detail !== path && refresh();
    window.addEventListener("brisa:fs", onFiles);
    const off = onZipChanged(path, () => (refresh(), changed(path)));
    return () => {
      if (openZips.get(path) === entry) openZips.delete(path);
      window.removeEventListener("brisa:fs", onFiles);
      void off.then((stop) => stop());
    };
  }, [dock, path]);

  const project = useMemo<Project>(() => ({
    ...outer,
    root: path,
    expanded: expanded.current,
    persist: () => {},
    openFile: (target, goto, preview) => inner.current && openEditor(inner.current, target, goto, preview),
  }), [path, outer]);

  /** One step back or forward, whichever file it was in. That file comes to the front. */
  const step = async (redo: boolean) => {
    const tabs = inner.current;
    if (!tabs) return;
    // What was just typed is a step too.
    await flushEditors(path).catch(() => {});
    const done = await (redo ? zipRedo(path) : zipUndo(path));
    if (!done) return;
    for (const [from, to] of done.renames) renameTabs(tabs, from, to);
    changed(path);
    // A file that this step took away takes its tab along.
    const there = new Set((await listFiles(path)).map((name) => `${path}/${name}`));
    for (const panel of [...tabs.panels]) if (panel.view.contentComponent === "editor" && !there.has(panel.id)) panel.api.close();
    if (done.path) openEditor(tabs, done.path);
  };
  const latest = useRef(step);
  latest.current = step;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // Nor in a project behind the one in front.
      if (!api.isActive || card.current?.closest("[inert]") || !isMod(e) || e.altKey || !(card.current?.contains(target) || target === document.body)) return;
      if (target.closest("input, textarea")) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && !(key === "y" && !e.shiftKey)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void latest.current(key === "y" || e.shiftKey);
    };
    // On the document's way down, after the window's own shortcuts and before the editor and the tree.
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [api]);

  const save = async (copy: boolean) => {
    const to = copy ? await pickFile({ title: "Save as Copy", defaultPath: path.replace(/(\.[^./]+)$/, " copy$1") }) : undefined;
    if (to === null) return;
    setBusy(true);
    setFailure("");
    try {
      await flushEditors(path);
      await zipSave(path, to);
    } catch (e) {
      setFailure(String(e));
    }
    setBusy(false);
  };

  const opened = useMemo(() => ({ path: file, asked: 0, select: () => {} }), [file]);
  const colorScheme = useSettings().values["appearance.theme"] === "light" ? "light" : "dark";
  const theme = useMemo<DockviewTheme>(() => ({ name: "islands", className: "dockview-theme-islands", colorScheme, gap: 0 }), [colorScheme]);
  const tabItems = useMemo(() => tabMenu(path), [path]);

  if (error) return <div className="fill"><div className="center error">{error}</div></div>;
  if (!ready) return <div className="fill"><div className="center">Reading {baseName(path)}…</div></div>;
  const count = `${state.changes} unsaved ${state.changes === 1 ? "change" : "changes"}`;
  return (
    <ProjectContext.Provider value={project}>
      <OpenFile.Provider value={opened}>
        <div ref={card} className="fill zip">
          <div className="zip-bar">
            <button disabled={!state.undo} title={state.undo ? K(`Undo ${state.undo} (⌘Z)`) : "Nothing to undo"} aria-label="Undo" onClick={() => void step(false)}>{undoIcon}</button>
            <button disabled={!state.redo} title={state.redo ? K(`Redo ${state.redo} (⇧⌘Z)`) : "Nothing to redo"} aria-label="Redo" onClick={() => void step(true)}>{redoIcon}</button>
            <span className={failure ? "zip-state error" : "zip-state"} title={failure || undefined}>{failure || (state.changes ? count : "No unsaved changes")}</span>
            <button disabled={busy} onClick={() => void save(true)}>Save as Copy…</button>
            <button className="primary" disabled={busy || !state.changes} title={`Write the changes into ${baseName(path)}`} onClick={() => void save(false)}>{busy ? "Saving…" : "Save"}</button>
          </div>
          <div className="zip-body">
            <div className="zip-files" style={{ width }}>
              {dock && <FilesCard api={api} containerApi={dock} params={{}} />}
            </div>
            {splitter}
            <div className="zip-editors">
              <DockviewReact
                theme={theme}
                components={components}
                defaultTabComponent={PanelTab}
                getTabContextMenuItems={tabItems}
                defaultRenderer="always"
                disableFloatingGroups
                onReady={({ api: tabs }) => {
                  inner.current = tabs;
                  tabs.addPanel({ id: "empty", component: "empty", title: "Editor" });
                  // A tab with nothing in it says nothing.
                  const heads = () => tabs.groups.forEach((group) => (group.header.hidden = group.panels.every((it) => it.id === "empty")));
                  heads();
                  tabs.onDidLayoutChange(heads);
                  tabs.onDidActivePanelChange(({ panel }) => setFile(panel?.view.contentComponent === "editor" ? panel.id : ""));
                  tabs.onDidRemovePanel(() => setTimeout(() => keepEditor(tabs), 0));
                  setDock(tabs);
                }}
              />
            </div>
          </div>
          {createPortal(<FindInFiles root={path} asked={finding} replace={replacing} onClose={() => setFinding(0)} onOpen={project.openFile} />, document.body)}
        </div>
      </OpenFile.Provider>
    </ProjectContext.Provider>
  );
}
