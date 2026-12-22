/** The saved views in the title bar. Click shows one; right-click edits it. */
import { ask, message } from "../dialog";
import type { DockviewApi } from "dockview-react";
import { useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ContextMenu, type MenuAt } from "../git/popups";
import { resetLayout } from "../find/actions";
import { fitMinimized } from "../minimize";
import { writeFile } from "../backend";
import { hideStash, loading, showSettings, useProject } from "../project";
import { icons, viewIcons } from "../icons";
import { arrange, floats, type Saved, spaced, toGrid, visible, withoutPreview, type Layout } from "./layout";
import { setting } from "../settings/store";
import { getSync } from "../sync/store";
import { makeGlobal, placeView, removeView, syncNew, useGlobalViews, withoutMark, type ProjectViews, type View } from "./store";
import "./views.css";

type Props = {
  dock: RefObject<DockviewApi | null>;
  value: ProjectViews;
  onChange: (next: ProjectViews) => void;
  onError: (error: string) => void;
};

type Draft = { view?: View; name: string; icon: string };

export function ViewBar({ dock, value, onChange, onError }: Props) {
  const { own, current, states } = value;
  const global = useGlobalViews(onError);
  const { root, openFile } = useProject();
  /** The timings of a switch go to a file that opens as a tab: they are too long for the title bar. */
  const report = (text: string) => {
    const path = `${root}/.brisa/view-timing-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`;
    writeFile(path, `${text}\n`).then(() => openFile(path), (e) => onError(String(e)));
  };
  const [draft, setDraft] = useState<Draft>();
  const [menu, setMenu] = useState<MenuAt>();
  const fail = (e: unknown) => message(String(e), { title: "Views", kind: "error" });

  /** The layout as it is, without a maximized card hiding the others. */
  const live = () => {
    const api = dock.current!;
    if (api.hasMaximizedGroup()) api.exitMaximizedGroup();
    const layout = api.toJSON() as unknown as Saved;
    const { floatingGroups: _, ...rest } = layout;
    return layout.floatingGroups ? { ...rest, floatingGroups: floats(layout) } : rest;
  };
  /** What the shown view has on screen: the cards of the other views are in the stash. */
  const snapshot = () => visible(live());

  /** How each view was left, once the live layout becomes the one of `id`. */
  const leaving = (id: string, shown = snapshot()) => {
    const next = { ...states };
    if (current && current !== id) next[current] = shown;
    delete next[id];
    return next;
  };

  /** Brings a view back. Showing the shown one resets it to what was saved. */
  const show = (view: View) => {
    const api = dock.current;
    if (!api) return;
    const before = live();
    const sizes = Object.fromEntries(api.panels.map((p) => [p.id, { width: p.api.width, height: p.api.height }]));
    const terminal = () => ({ id: `terminal-${crypto.randomUUID()}`, contentComponent: "terminal", title: "Terminal", params: {} });
    // `reuseExistingPanels` moves open cards instead of starting them again.
    const load = (layout: Layout) => {
      // One pass after loading, not one per layout event.
      loading.on = true;
      // Each card that becomes active during a load asks for the focus, and on some Linux web views every
      // focus call costs 300 ms or more (input method). Only the card in front gets it, once, after.
      const focus = HTMLElement.prototype.focus;
      HTMLElement.prototype.focus = function (this: HTMLElement, ...args: Parameters<typeof focus>) {
        if (!loading.on) focus.apply(this, args);
      };
      const undoTabReads = skipTabReads();
      const undoHide = hideWhileLoading();
      try {
        timing?.mark("arrange");
        api.fromJSON(spaced(setting("preview.enabled") ? layout : withoutPreview(layout)) as never, { reuseExistingPanels: true });
        timing?.mark("fromJSON");
      } finally {
        loading.on = false;
        HTMLElement.prototype.focus = focus;
        undoHide();
        undoTabReads();
      }
      showActiveTabs();
      api.activePanel?.focus();
      fitMinimized(api);
      hideStash(api);
      timing?.mark("fit+stash");
    };
    const timing = setting("debug.viewTiming") ? startTiming(view.name, api, report) : undefined;
    const left = view.id === current ? undefined : states[view.id];
    const next = leaving(view.id, visible(before));
    try {
      load(arrange(view, left, before, terminal, Object.values(next), sizes));
      onChange({ own, current: view.id, states: next });
      timing?.loaded();
    } catch (e) {
      load(before);
      void fail(`${view.name} could not be shown. ${e}`);
    }
  };

  /** Keeps `view` where it is, or moves it to the other scope. `adopt`: it is the layout on screen. */
  const store = async (view: View, toGlobal: boolean, adopt: boolean) => {
    const next = await placeView(value, view, toGlobal);
    onChange(adopt ? { ...next, current: view.id, states: leaving(view.id) } : next);
  };

  const save = ({ view, name, icon }: Draft) => {
    setDraft(undefined);
    const grid = view?.grid ?? toGrid(snapshot());
    const edited = { ...view, id: view?.id ?? crypto.randomUUID(), name: name.trim(), icon, grid };
    // A new view goes where the setting says; one that exists stays where it is, synced or not.
    const isGlobal = view ? global.some((v) => v.id === view.id) : setting("viewBar.saveAs") === "global";
    const sync = view ? !!view.synced : syncNew(setting("viewBar.syncNew"));
    placeView(value, edited, isGlobal, sync)
      .then((next) => onChange(view ? next : { ...next, current: edited.id, states: leaving(edited.id) }))
      .catch(fail);
  };

  /** Pinning the shown view keeps it as it is on screen now. */
  const togglePin = (view: View, isGlobal: boolean) => {
    const grid = !view.pinned && view.id === current ? toGrid(snapshot()) : view.grid;
    store({ ...view, grid, pinned: !view.pinned }, isGlobal, false).catch(fail);
  };

  const remove = async (view: View) => {
    const sure = await ask(`Delete the view “${view.name}”? The open cards stay.`, { title: "Delete view", okLabel: "Delete" });
    if (!sure) return;
    onChange(await removeView(value, view));
  };

  const openMenu = (e: React.MouseEvent, view: View, isGlobal: boolean) => {
    e.preventDefault();
    const sync = getSync().enabled;
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        ...(view.id === current ? [{ label: "Reset to Saved Layout", run: () => show(view) }] : []),
        { label: view.pinned ? "Unpin Layout" : "Pin Layout", run: () => togglePin(view, isGlobal) },
        {
          label: "Update to Current Layout",
          hint: isGlobal ? "all projects" : undefined,
          run: () => void store({ ...view, grid: toGrid(snapshot()) }, isGlobal, true).catch(fail),
        },
        { label: "Rename / Change Icon…", run: () => setDraft({ view, name: view.name, icon: view.icon }) },
        "separator",
        isGlobal
          ? { label: "Make Local to This Project…", run: () => void makeLocal(view).catch(fail) }
          : { label: "Make Global (All Projects)…", run: () => void makeGlobal(value, view, syncNew(setting("viewBar.syncNew"))).then((next) => next && onChange(next)).catch(fail) },
        {
          label: view.synced ? "✓ Sync Between Computers" : "Sync Between Computers",
          hint: !isGlobal ? "make global first" : !sync && !view.synced ? "turn on Settings > Sync" : undefined,
          disabled: !isGlobal || (!sync && !view.synced),
          run: () => void placeView(value, view, true, !view.synced).then(onChange).catch(fail),
        },
        "separator",
        { label: "Manage Views in Settings…", run: () => showSettings("viewBar") },
        { label: "Delete…", hint: isGlobal ? "everywhere" : undefined, run: () => void remove(view).catch(fail) },
      ],
    });
  };

  const makeLocal = async (view: View) => {
    const sure = await ask(`Make “${view.name}” local to this project? Other projects and computers lose it.`, {
      title: "Make view local",
      okLabel: "Make Local",
    });
    if (sure) onChange(await placeView(value, withoutMark(view), false));
  };

  const button = (view: View, isGlobal: boolean) => (
    <button
      key={view.id}
      className={view.id === current ? "on" : ""}
      title={`${view.name} (${isGlobal ? (view.synced ? "all projects, synced" : "all projects") : "this project"}${view.pinned ? ", pinned" : ""})`}
      onClick={() => show(view)}
      onContextMenu={(e) => openMenu(e, view, isGlobal)}
    >
      {viewIcons[view.icon] ?? viewIcons.layout}
      <span>{view.name}</span>
    </button>
  );
  // A view of this project hides a global one with the same name.
  const visibleGlobal = global.filter((view) => !own.some((v) => v.name === view.name));
  const none = visibleGlobal.length + own.length === 0;
  const shown = [...visibleGlobal, ...own].find((view) => view.id === current);

  return (
    <div className="views" data-tauri-drag-region="false">
      {visibleGlobal.map((view) => button(view, true))}
      {own.map((view) => button(view, false))}
      {shown && (
        <button className="add" title={`Reset ${shown.name} to its saved layout`} onClick={() => show(shown)}>↺</button>
      )}
      <button
        className="add"
        title="Reset the card layout…"
        aria-label="Reset the card layout"
        onClick={() => dock.current && void resetLayout(dock.current)}
      >
        {icons.resetLayout}
      </button>
      <button
        className="add"
        title="Save the current layout as a view"
        onClick={() => setDraft({ name: "", icon: "layout" })}
      >
        {viewIcons.add}
        {none && <span>Save view</span>}
      </button>
      <button className="add" title="Views settings" aria-label="Views settings" onClick={() => showSettings("viewBar")}>
        {icons.settings}
      </button>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {draft && <ViewDialog draft={draft} onChange={setDraft} onSave={save} onClose={() => setDraft(undefined)} />}
    </div>
  );
}

/**
 * Dockview scrolls each tab it activates into view by reading its position, and each read forces a layout of the
 * whole page: 13 cards cost 1.3 s on a Linux web view. While a view loads those reads answer 0 (the scroll is
 * done once afterwards, in `showActiveTabs`).
 */
/**
 * Takes the card area out of layout while a layout loads: dockview measures after every step, and each
 * measure forces a full layout of the page (about 130 ms on some Linux web views, 15 times per switch).
 * Scroll positions do not survive display: none, so they are saved and put back.
 */
function hideWhileLoading() {
  // The shell holds the grid and the layer every card is drawn in, which is a sibling of the grid.
  const root = document.querySelector<HTMLElement>(".dv-dockview")?.closest<HTMLElement>(".dockview-theme-islands");
  if (!root) return () => {};
  const scrolled: [HTMLElement, number, number][] = [];
  root.querySelectorAll<HTMLElement>("*").forEach((el) => {
    if (el.scrollTop || el.scrollLeft) scrolled.push([el, el.scrollLeft, el.scrollTop]);
  });
  // A hidden header measures 0, and dockview keeps that. Hand it the size the headers had instead.
  const header = (vertical: boolean) => {
    const el = root.querySelector<HTMLElement>(`.dv-tabs-and-actions-container${vertical ? "" : ":not(.dv-groupview-header-vertical)"}`);
    return vertical ? el?.offsetWidth ?? 0 : el?.offsetHeight ?? 0;
  };
  const sizes = { offsetHeight: header(false), offsetWidth: root.querySelector(".dv-groupview-header-vertical") ? header(true) : 0 };
  const undo: (() => void)[] = [];
  for (const name of ["offsetHeight", "offsetWidth"] as const) {
    const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, name);
    const read = d?.get;
    if (!read) continue;
    Object.defineProperty(HTMLElement.prototype, name, {
      ...d,
      get(this: HTMLElement) {
        return this.classList?.contains("dv-tabs-and-actions-container") ? sizes[name] : read.call(this);
      },
    });
    undo.push(() => Object.defineProperty(HTMLElement.prototype, name, d));
  }
  root.style.display = "none";
  return () => {
    undo.forEach((restore) => restore());
    root.style.display = "";
    // Dockview then moves every card layer on the next frame, measuring after each one. The card contents
    // are skipped until it is done, so each measure only lays out the layer boxes.
    root.classList.add("settling");
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("settling")));
    for (const [el, left, top] of scrolled) {
      el.scrollLeft = left;
      el.scrollTop = top;
    }
  };
}

function skipTabReads() {
  const undo: (() => void)[] = [];
  const skip = (proto: object, name: string) => {
    const d = Object.getOwnPropertyDescriptor(proto, name);
    const read = d?.get;
    if (!read) return;
    Object.defineProperty(proto, name, {
      ...d,
      get(this: HTMLElement) {
        return this.classList?.contains("dv-tab") || this.classList?.contains("dv-tabs-container") ? 0 : read.call(this);
      },
    });
    undo.push(() => Object.defineProperty(proto, name, d));
  };
  for (const name of ["offsetLeft", "offsetTop", "offsetWidth", "offsetHeight"]) skip(HTMLElement.prototype, name);
  for (const name of ["clientWidth", "clientHeight", "scrollLeft", "scrollTop"]) skip(Element.prototype, name);
  // Floating cards clamp themselves into the window by measuring after every add; the saved layout is already in bounds.
  const rect = Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect");
  if (rect?.value) {
    Object.defineProperty(Element.prototype, "getBoundingClientRect", {
      ...rect,
      value(this: Element) {
        return this.classList?.contains("dv-resize-container") ? new DOMRect() : rect.value.call(this);
      },
    });
    undo.push(() => Object.defineProperty(Element.prototype, "getBoundingClientRect", rect));
  }
  return () => undo.forEach((restore) => restore());
}

/** Brings each card group's active tab into view, once the layout is final. */
function showActiveTabs() {
  document.querySelectorAll<HTMLElement>(".dv-tab.dv-active-tab").forEach((tab) => {
    const bar = tab.parentElement;
    if (!bar) return;
    if (tab.offsetLeft < bar.scrollLeft || tab.offsetLeft + tab.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = tab.offsetLeft;
  });
}

/**
 * What one full layout costs now, and what it costs with each big part of the window left out: where the
 * time of every dockview step goes. The parts blink for a moment.
 */
function layoutProbe() {
  let flip = 0;
  const cost = () => {
    document.body.style.paddingLeft = `${++flip % 2}px`;
    const t = performance.now();
    void document.body.offsetHeight;
    return Math.round(performance.now() - t);
  };
  const lines = [
    `Elements: ${document.querySelectorAll("*").length}, running animations: ${document.getAnimations().length}`,
    `Layout probe, everything: ${cost()} ms (again ${cost()} ms)`,
  ];
  // Each card's own layer: how many elements it has, whether it is drawn, and what laying it out costs alone.
  document.querySelectorAll<HTMLElement>(".dv-render-overlay").forEach((layer) => {
    const inner = layer.firstElementChild as HTMLElement | null;
    const name = (inner?.firstElementChild?.className || inner?.className || "-").toString().split(" ")[0];
    const t = performance.now();
    layer.style.paddingLeft = "1px";
    void layer.offsetHeight;
    layer.style.paddingLeft = "";
    const ms = Math.round(performance.now() - t);
    const shown = layer.style.display === "none" ? "out of layout" : layer.style.visibility === "hidden" ? "hidden" : "shown";
    lines.push(`  ${name}: ${layer.querySelectorAll("*").length} elements, ${shown}, ${ms} ms`);
  });
  document.body.style.paddingLeft = "";
  return lines;
}

/** Setting `debug.viewTiming`: what a switch cost, shown in the title bar. */
function startTiming(name: string, api: DockviewApi, show: (text: string) => void) {
  const cards = api.panels.length;
  const t0 = performance.now();
  let last = t0;
  const phases: string[] = [];
  const long: number[] = [];
  // Every dockview event during the load, with the time since the one before: the slow step is the gap before the event.
  const gaps: { at: string; ms: number }[] = [];
  const kind = (p?: { view?: { contentComponent?: string } } | null) => p?.view?.contentComponent ?? "";
  const note = (what: string) => {
    const now = performance.now();
    gaps.push({ at: what, ms: Math.round(now - last) });
    last = now;
  };
  // Reads that force a layout, with the time each took and who asked.
  const reads = { calls: 0, ms: 0, by: new Map<string, number>() };
  const restore: (() => void)[] = [];
  const spy = (proto: object, name: string, kind: "method" | "getter") => {
    const d = Object.getOwnPropertyDescriptor(proto, name);
    const original = kind === "method" ? d?.value : d?.get;
    if (!original) return;
    const wrapped = function (this: unknown, ...args: unknown[]) {
      const t = performance.now();
      const result = original.apply(this, args);
      const took = performance.now() - t;
      reads.calls++;
      reads.ms += took;
      if (took > 1) {
        const where = (new Error().stack ?? "").split("\n").slice(2, 4).map((l) => l.replace(/^\s*at\s+/, "").replace(/\(?(https?|tauri):\/\/[^/]+\//, "(").slice(0, 60)).join(" < ");
        reads.by.set(`${name} ${where}`, (reads.by.get(`${name} ${where}`) ?? 0) + took);
      }
      return result;
    };
    Object.defineProperty(proto, name, kind === "method" ? { ...d, value: wrapped } : { ...d, get: wrapped });
    restore.push(() => Object.defineProperty(proto, name, d!));
  };
  spy(Element.prototype, "getBoundingClientRect", "method");
  for (const name of ["clientWidth", "clientHeight", "scrollWidth", "scrollHeight", "clientTop"]) spy(Element.prototype, name, "getter");
  for (const name of ["offsetWidth", "offsetHeight", "offsetTop", "offsetLeft", "innerText"]) spy(HTMLElement.prototype, name, "getter");
  for (const name of ["scrollTop", "scrollLeft"]) spy(Element.prototype, name, "getter");
  spy(Element.prototype, "getClientRects", "method");
  spy(Element.prototype, "scrollIntoView", "method");
  spy(Document.prototype, "elementFromPoint", "method");
  spy(CSSStyleDeclaration.prototype, "getPropertyValue", "method");
  spy(window, "getComputedStyle", "method");
  const listeners = [
    api.onDidAddPanel((p) => note(`add ${kind(p)}`)),
    api.onDidRemovePanel((p) => note(`remove ${kind(p)}`)),
    api.onDidMovePanel((e) => note(`move ${kind(e.panel)}`)),
    api.onDidAddGroup(() => note("add group")),
    api.onDidRemoveGroup(() => note("remove group")),
    api.onDidActivePanelChange((e) => note(`active ${kind(e.panel)}`)),
    api.onDidLayoutChange(() => note("layout")),
  ];
  const watch = new PerformanceObserver((list) => list.getEntries().forEach((e) => long.push(Math.round(e.duration))));
  try {
    watch.observe({ entryTypes: ["longtask"] });
  } catch { /* Not every web view reports long tasks. */ }
  return {
    mark(phase: string) {
      const now = performance.now();
      phases.push(`${phase} ${Math.round(now - last)}`);
      last = now;
    },
    loaded() {
      this.mark("onChange");
      listeners.forEach((l) => l.dispose());
      restore.forEach((undo) => undo());
      const top = [...reads.by].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([who, ms]) => `${who} ${Math.round(ms)}`).join("; ");
      const slow = gaps.filter((g) => g.ms >= 20).sort((a, b) => b.ms - a.ms).slice(0, 5).map((g) => `${g.at} ${g.ms}`).join("; ");
      const sync = Math.round(performance.now() - t0);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const frames = Math.round(performance.now() - t0);
        setTimeout(() => {
          watch.disconnect();
          const gl = document.createElement("canvas").getContext("webgl");
          const renderer = gl?.getExtension("WEBGL_debug_renderer_info");
          const gpu = gl && renderer ? String(gl.getParameter(renderer.UNMASKED_RENDERER_WEBGL)) : "no webgl";
          show([
            `View: ${name}`,
            `Handler: ${sync} ms (${phases.join(", ")})`,
            `Two frames: ${frames} ms`,
            `Long tasks: [${long.join(", ")}] ms`,
            `Cards: ${cards}`,
            `Layout reads during the switch: ${reads.calls} calls, ${Math.round(reads.ms)} ms. Slowest askers: ${top || "none over 1 ms"}`,
            `Slowest steps: ${slow || "none over 20 ms"}`,
            `Pixel ratio: ${devicePixelRatio}`,
            `GPU: ${gpu}`,
            ...layoutProbe(),
          ].join("\n"));
        }, 3000);
      }));
    },
  };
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
        <div className="buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!draft.name.trim()}>Save</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
