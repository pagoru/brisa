/** The saved views in the title bar. Click shows one; right-click edits it. */
import { ask, message } from "@tauri-apps/plugin-dialog";
import type { DockviewApi } from "dockview-react";
import { useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ContextMenu, type MenuAt } from "../git/popups";
import { viewIcons } from "../icons";
import { applyGrid, toGrid, type Layout } from "./layout";
import { changeGlobal, useGlobalViews, type View } from "./store";
import "./views.css";

type Props = {
  dock: RefObject<DockviewApi | null>;
  /** The views of this project, and the one shown last. */
  own: View[];
  current: string;
  onChange: (own: View[], current: string) => void;
  onError: (error: string) => void;
};

type Draft = { view?: View; name: string; icon: string; global: boolean };

export function ViewBar({ dock, own, current, onChange, onError }: Props) {
  const global = useGlobalViews(onError);
  const [draft, setDraft] = useState<Draft>();
  const [menu, setMenu] = useState<MenuAt>();
  const fail = (e: unknown) => message(String(e), { title: "Views", kind: "error" });

  /** The layout as it is, without a maximized card hiding the others. */
  const snapshot = () => {
    const api = dock.current!;
    if (api.hasMaximizedGroup()) api.exitMaximizedGroup();
    return api.toJSON() as unknown as Layout;
  };

  const show = (view: View) => {
    const api = dock.current;
    if (!api) return;
    const before = snapshot();
    const terminal = () => ({ id: `terminal-${crypto.randomUUID()}`, contentComponent: "terminal", title: "Terminal", params: {} });
    // `reuseExistingPanels` moves open cards instead of starting them again.
    const load = (layout: Layout) => api.fromJSON(layout as never, { reuseExistingPanels: true });
    try {
      load(applyGrid(view.grid, before, terminal));
      onChange(own, view.id);
    } catch (e) {
      load(before);
      void fail(`${view.name} could not be shown. ${e}`);
    }
  };

  /** Puts `view` in its scope, taking it out of the other one. */
  const store = async (view: View, toGlobal: boolean) => {
    const put = (list: View[]) =>
      list.some((v) => v.id === view.id) ? list.map((v) => (v.id === view.id ? view : v)) : [...list, view];
    const drop = (list: View[]) => list.filter((v) => v.id !== view.id);
    await changeGlobal(toGlobal ? put : drop);
    onChange(toGlobal ? drop(own) : put(own), view.id);
  };

  const save = ({ view, name, icon, global }: Draft) => {
    setDraft(undefined);
    const grid = view?.grid ?? toGrid(snapshot());
    store({ id: view?.id ?? crypto.randomUUID(), name: name.trim(), icon, grid }, global).catch(fail);
  };

  const remove = async (view: View) => {
    const sure = await ask(`Delete the view “${view.name}”? The open cards stay.`, { title: "Delete view", okLabel: "Delete" });
    if (!sure) return;
    await changeGlobal((list) => list.filter((v) => v.id !== view.id));
    onChange(own.filter((v) => v.id !== view.id), current === view.id ? "" : current);
  };

  const openMenu = (e: React.MouseEvent, view: View, isGlobal: boolean) => {
    e.preventDefault();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: "Update to Current Layout", run: () => void store({ ...view, grid: toGrid(snapshot()) }, isGlobal).catch(fail) },
        { label: "Edit…", run: () => setDraft({ view, name: view.name, icon: view.icon, global: isGlobal }) },
        "separator",
        { label: "Delete…", run: () => void remove(view).catch(fail) },
      ],
    });
  };

  const button = (view: View, isGlobal: boolean) => (
    <button
      key={view.id}
      className={view.id === current ? "on" : ""}
      title={`${view.name} (${isGlobal ? "all projects" : "this project"})`}
      onClick={() => show(view)}
      onContextMenu={(e) => openMenu(e, view, isGlobal)}
    >
      {viewIcons[view.icon] ?? viewIcons.layout}
      <span>{view.name}</span>
    </button>
  );
  const none = global.length + own.length === 0;

  return (
    <div className="views" data-tauri-drag-region="false">
      {global.map((view) => button(view, true))}
      {own.map((view) => button(view, false))}
      <button
        className="add"
        title="Save the current layout as a view"
        onClick={() => setDraft({ name: "", icon: "layout", global: false })}
      >
        {viewIcons.add}
        {none && <span>Save view</span>}
      </button>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {draft && <ViewDialog draft={draft} onChange={setDraft} onSave={save} onClose={() => setDraft(undefined)} />}
    </div>
  );
}

type DialogProps = { draft: Draft; onChange: (d: Draft) => void; onSave: (d: Draft) => void; onClose: () => void };

function ViewDialog({ draft, onChange, onSave, onClose }: DialogProps) {
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="dialog"
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.name.trim()) onSave(draft);
        }}
      >
        <strong>{draft.view ? "Edit view" : "Save the current layout as a view"}</strong>
        <input
          autoFocus
          value={draft.name}
          placeholder="Name"
          spellCheck={false}
          onChange={(e) => onChange({ ...draft, name: e.target.value })}
        />
        <div className="view-icons" role="radiogroup" aria-label="Icon">
          {Object.entries(viewIcons).filter(([name]) => name !== "add").map(([name, icon]) => (
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={draft.icon === name}
              aria-label={name}
              onClick={() => onChange({ ...draft, icon: name })}
            >
              {icon}
            </button>
          ))}
        </div>
        {[false, true].map((global) => (
          <label key={String(global)}>
            <input type="radio" checked={draft.global === global} onChange={() => onChange({ ...draft, global })} />
            {global ? "All projects" : "Only this project"}
          </label>
        ))}
        <div className="buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!draft.name.trim()}>Save</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
