/**
 * The completion dialog (docs/editor-popups.md): one card with the list on the left and the selected row's preview on
 * the right, shimmer placeholders while a package search runs, and a footer with the keys and the search progress.
 * CodeMirror still decides what is offered, which row is selected and what Tab does; its own tooltip is hidden.
 */
import {
  acceptCompletion, closeCompletion, completionStatus, currentCompletions, selectedCompletionIndex, setSelectedCompletion,
  type Completion,
} from "@codemirror/autocomplete";
import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import { REGISTRIES, STATUS_EVENT, type Status } from "./registry";
import { keysHint, progressDom } from "./registryStatus";

export type Docs = () => Node | { dom: Node } | null | Promise<Node | { dom: Node } | null>;
/** What the panel reads from a row, beside CodeMirror's own fields. */
export type PanelOption = Completion & { kind?: string; returns?: string; docs?: Docs; badge?: string };

type Section = { name: string; rank: number; rows: { c: PanelOption; i: number }[]; searching?: boolean };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
};

const sectionOf = (c: Completion) => {
  const s = c.section;
  return typeof s === "string" ? { name: s, rank: 0 } : s ? { name: s.name, rank: typeof s.rank === "number" ? s.rank : 0 } : { name: "", rank: 0 };
};

export const completionPanel = (icon: (c: Completion) => HTMLElement) =>
  ViewPlugin.define((view: EditorView) => {
    let panel: HTMLElement | undefined;
    let status: Status | null = null;
    let frame = 0;
    let shown: PanelOption | undefined;
    let previewFor: PanelOption | undefined;
    /** The docs of a row are asked once. */
    const docs = new WeakMap<PanelOption, Promise<Node | null>>();

    const parent = () => document.querySelector<HTMLElement>(".editor-popups") ?? document.body;
    const hide = () => {
      panel?.remove();
      panel = undefined;
      shown = previewFor = undefined;
    };

    const accept = () => (acceptCompletion(view), view.focus());

    function listOf(rows: PanelOption[], word: string, selected: number) {
      const sections = new Map<string, Section>();
      rows.forEach((c, i) => {
        const { name, rank } = sectionOf(c);
        if (!sections.has(name)) sections.set(name, { name, rank, rows: [] });
        sections.get(name)!.rows.push({ c, i });
      });
      // A registry that has not answered yet shows placeholders under its own heading.
      for (const r of REGISTRIES) {
        if (status?.progress[r.id]?.state === "searching" && !sections.has(r.heading)) {
          sections.set(r.heading, { name: r.heading, rank: r.rank, rows: [], searching: true });
        }
      }
      if (status?.progress.missing?.state === "searching" && !rows.length) sections.set("missing", { name: "Not installed", rank: -2, rows: [], searching: true });
      const list = el("div", "cp-list");
      for (const s of [...sections.values()].sort((a, b) => a.rank - b.rank)) {
        if (s.name) list.append(el("div", "cp-sec", s.name.startsWith("Search:") ? `⌕ ${s.name}` : s.name));
        if (s.searching) {
          list.append(el("div", "cp-skeleton"), el("div", "cp-skeleton short"));
          continue;
        }
        for (const { c, i } of s.rows) {
          const row = el("div", i === selected ? "cp-row sel" : "cp-row");
          row.append(icon(c));
          const label = el("span", "cp-label");
          const n = c.label.toLowerCase().startsWith(word.toLowerCase()) ? word.length : 0;
          if (n) label.append(el("b", "", c.label.slice(0, n)), c.label.slice(n));
          else label.textContent = c.label;
          row.append(label);
          if (c.detail) row.append(el("span", "cp-detail", c.detail));
          if (c.returns) row.append(el("small", "", c.returns));
          row.addEventListener("mousedown", (e) => {
            e.preventDefault();
            view.dispatch({ effects: setSelectedCompletion(i) });
            if (e.detail >= 2) accept();
          });
          list.append(row);
        }
      }
      return list;
    }

    function preview(c: PanelOption | undefined, pane: HTMLElement) {
      pane.replaceChildren();
      if (!c?.docs) return false;
      let asked = docs.get(c);
      if (!asked) {
        asked = Promise.resolve(c.docs()).then((n) => (n && "dom" in n ? n.dom : n), () => null);
        docs.set(c, asked);
      }
      pane.append(el("div", "cp-skeleton wide"), el("div", "cp-skeleton"), el("div", "cp-skeleton short"));
      asked.then((node) => {
        if (shown !== c || !panel?.contains(pane)) return;
        pane.replaceChildren();
        if (node) pane.append(node);
        else panel.classList.remove("has-preview");
        // The buttons of the card.
        pane.querySelectorAll<HTMLElement>("[data-act]").forEach((b) =>
          b.addEventListener("mousedown", (e) => {
            e.preventDefault();
            if (b.dataset.act === "add") accept();
            else if (b.dataset.act === "back") closeCompletion(view);
          }));
        place();
      });
      return true;
    }

    function place() {
      if (!panel) return;
      const head = view.state.selection.main.head;
      const typed = /[\w$]*$/.exec(view.state.sliceDoc(Math.max(0, head - 80), head))![0].length;
      const at = view.coordsAtPos(head - typed) ?? view.coordsAtPos(head);
      if (!at) return;
      // The columns scroll when the card is taller than the room above or below the text (the footer takes ~40px).
      const room = Math.max(at.top, innerHeight - at.bottom) - 6 - 8 - 44;
      panel.style.setProperty("--cp-max", `${Math.max(120, Math.min(340, room))}px`);
      const width = panel.offsetWidth, height = panel.offsetHeight;
      const left = Math.max(8, Math.min(at.left - 40, innerWidth - width - 8));
      const below = at.bottom + 6;
      const top = below + height > innerHeight - 8 && at.top - height - 6 > 8 ? at.top - height - 6 : below;
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
    }

    function render() {
      frame = 0;
      const st = completionStatus(view.state);
      const rows = currentCompletions(view.state) as PanelOption[];
      const busy = !!status && Object.values(status.progress).some((p) => p.state === "searching");
      if (!st || (!rows.length && !busy) || !view.hasFocus) return hide();
      const index = selectedCompletionIndex(view.state) ?? 0;
      const current = rows[index];
      const head = view.state.selection.main.head;
      const word = /[\w$]*$/.exec(view.state.sliceDoc(Math.max(0, head - 80), head))![0];
      const first = !panel;
      if (!panel) {
        panel = el("div", `cp ${view.themeClasses}`);
        // The editor keeps the focus when the panel is clicked.
        panel.addEventListener("mousedown", (e) => e.preventDefault());
        parent().append(panel);
      }
      const old = panel.querySelector(".cp-list");
      const scroll = old?.scrollTop ?? 0;
      const list = listOf(rows, word, index);
      const body = el("div", "cp-cols");
      const pane = el("div", "cp-prev");
      body.append(list, pane);
      const foot = el("div", "cp-foot");
      const counts = (name: string) => rows.filter((r) => sectionOf(r).name === name).length;
      const summary = [["Local", counts("Local")], ["Project", counts("Project files")], ["Installed", counts("Installed libraries")]].filter(([, n]) => n);
      foot.append(keysHint(), status ? progressDom(status) : el("span", "cp-note", summary.map(([a, b]) => `${a} ${b}`).join(" · ")));
      panel.replaceChildren(body, foot);
      shown = current;
      panel.classList.toggle("has-preview", preview(current, pane));
      list.scrollTop = scroll;
      list.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
      if (first) panel.classList.add("enter");
      place();
    }

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(render);
    };
    const onStatus = (event: Event) => {
      if (!view.hasFocus) return;
      status = (event as CustomEvent<Status | null>).detail;
      schedule();
    };
    window.addEventListener(STATUS_EVENT, onStatus);
    const closed = () => hide();
    view.dom.addEventListener("blur", closed, true);
    return {
      update(_: ViewUpdate) {
        // A finished search stays in the footer while the popup is open and goes with it.
        if (status && !completionStatus(view.state)) status = null;
        schedule();
      },
      destroy() {
        window.removeEventListener(STATUS_EVENT, onStatus);
        view.dom.removeEventListener("blur", closed, true);
        cancelAnimationFrame(frame);
        hide();
      },
    };
  });
