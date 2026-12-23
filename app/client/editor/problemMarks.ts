import { forEachDiagnostic, type Diagnostic } from "@codemirror/lint";
import { EditorSelection, StateField, type EditorState } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { editorActions } from "./actions";

const icon = (paths: string) =>
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden>${paths}</svg>`;
const errorIcon = icon('<circle cx="8" cy="8" r="6"/><path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4"/>');
const warningIcon = icon('<path d="M8 2.2l6.2 11H1.8z"/><path d="M8 6.6v3M8 11.6v.1"/>');
const up = icon('<path d="M3.5 10l4.5-4.5 4.5 4.5"/>');
const down = icon('<path d="M3.5 6l4.5 4.5L12.5 6"/>');

type Reading = { list: Found[]; ticks: { d: Found; top: number }[]; height: number; total: number; caret: number };
type Found = Diagnostic & { error: boolean };

const found = (view: EditorView) => {
  const list: Found[] = [];
  forEachDiagnostic(view.state, (d, from, to) => list.push({ ...d, from, to, error: d.severity === "error" }));
  return list.sort((a, b) => a.from - b.from);
};

/** Moves to the next (or previous) problem after the caret, wrapping around. */
function jump(view: EditorView, step: 1 | -1) {
  const list = found(view);
  if (!list.length) return false;
  const head = view.state.selection.main.head;
  const target =
    step === 1
      ? (list.find((d) => d.from > head) ?? list[0])
      : ([...list].reverse().find((d) => d.from < head) ?? list[list.length - 1]);
  go(view, target);
  return true;
}

function go(view: EditorView, d: Diagnostic) {
  view.dispatch({ selection: EditorSelection.cursor(d.from), effects: EditorView.scrollIntoView(d.from, { y: "center" }), userEvent: "select" });
  view.focus();
}

/**
 * Where the problems of the open file are: a small chip in the top right corner with the counts and arrows,
 * and a lane next to the scrollbar with a tick for each one. F2 and Shift-F2 jump to the next and previous.
 */
const marks = ViewPlugin.fromClass(
  class {
    chip = document.createElement("div");
    lane = document.createElement("div");
    here = document.createElement("div");
    key: string | undefined;
    /** Read again only when the problems or the text change: there can be hundreds. */
    list: Found[] | undefined;

    constructor(readonly view: EditorView) {
      this.chip.className = "cm-problems-chip";
      this.lane.className = "cm-problems-lane";
      this.here.className = "here";
      this.chip.addEventListener("mousedown", (e) => e.preventDefault());
      this.chip.addEventListener("click", (e) => {
        const button = (e.target as HTMLElement).closest("button");
        if (button) jump(view, button.dataset.step === "prev" ? -1 : 1);
      });
      view.dom.append(this.chip, this.lane);
      view.requestMeasure(this.measure);
    }

    update(update: ViewUpdate) {
      // Diagnostics arrive as effects, so check on every update: it only redraws when something differs.
      if (update.docChanged || update.transactions.some((t) => t.effects.length)) this.list = undefined;
      // The measuring waits for the editor's own measure step, so no update forces a layout.
      this.view.requestMeasure(this.measure);
    }

    measure = {
      key: this,
      read: () => this.read(),
      write: (read: Reading) => this.draw(read),
    };

    read() {
      const view = this.view;
      const list = (this.list ??= found(view));
      const height = view.dom.clientHeight;
      const total = Math.max(view.contentHeight, 1);
      const caret = view.lineBlockAt(view.state.selection.main.head).top;
      const ticks = list.map((d) => ({ d, top: view.lineBlockAt(d.from).top }));
      return { list, ticks, height, total, caret };
    }

    draw({ list, ticks, height, total, caret }: Reading) {
      const place = (el: HTMLElement, top: number) => (el.style.top = `${(top / total) * height}px`);
      // The caret moves on every key: only its line moves, the ticks stay.
      if (list.length) place(this.here, caret);
      // Where the ticks end up on screen, so a line more far away does not draw hundreds again.
      const key = ticks.map(({ d, top }) => `${Math.round((top / total) * height)} ${d.severity} ${d.message}`).join("\n");
      if (key === this.key) return;
      this.key = key;
      const view = this.view;
      const errors = list.filter((d) => d.error).length;
      const warnings = list.length - errors;
      this.chip.hidden = !list.length;
      view.dom.toggleAttribute("data-problems", list.length > 0);
      view.requestMeasure();
      this.lane.hidden = !list.length;
      this.chip.innerHTML =
        `<span class="errors${errors ? "" : " none"}">${errorIcon}${errors}</span>` +
        `<span class="warnings${warnings ? "" : " none"}">${warningIcon}${warnings}</span>` +
        `<button data-step="prev" title="Previous problem (⇧F2)">${up}</button><button data-step="next" title="Next problem (F2)">${down}</button>`;
      this.lane.replaceChildren();
      // Errors last, so a warning never hides one on the same line.
      for (const { d, top, i } of ticks.map((t, i) => ({ ...t, i })).sort((a, b) => Number(a.d.error) - Number(b.d.error))) {
        const tick = document.createElement("button");
        tick.className = d.error ? "tick error" : "tick warning";
        tick.title = d.message;
        place(tick, top);
        tick.addEventListener("mousedown", (e) => e.preventDefault());
        // Where the problem is now: the text may have moved a little without a redraw.
        tick.addEventListener("click", () => go(view, (this.list ?? found(view))[i] ?? d));
        this.lane.append(tick);
      }
      this.lane.append(this.here);
    }

    destroy() {
      this.chip.remove();
      this.lane.remove();
    }
  },
);

/** The lines beside the chip keep its room at their end, so the end of a long one can be scrolled to or wraps before it. */
const beside = Decoration.line({ class: "cm-beside-chip" });
const besideLines = (state: EditorState) =>
  Decoration.set([1, 2].filter((n) => n <= state.doc.lines).map((n) => beside.range(state.doc.line(n).from)));
const room = StateField.define<DecorationSet>({
  create: besideLines,
  update: (value, tr) => (tr.docChanged ? besideLines(tr.state) : value),
  provide: (field) => EditorView.decorations.from(field),
});

export const problemMarks = [
  marks,
  room,
  editorActions.of({ GotoNextError: (v) => jump(v, 1), GotoPreviousError: (v) => jump(v, -1) }),
  EditorView.theme({
    "&[data-problems] .cm-beside-chip": { paddingRight: "190px" },
    ".cm-problems-chip": {
      position: "absolute",
      top: "6px",
      right: "26px",
      zIndex: 5,
      display: "flex",
      alignItems: "center",
      gap: "10px",
      padding: "2px 4px 2px 10px",
      borderRadius: "var(--radius)",
      backgroundColor: "var(--glass, var(--raised))",
      backdropFilter: "blur(6px)",
      boxShadow: "0 2px 10px #0006",
      font: "13px var(--font-ui)",
    },
    ".cm-problems-chip[hidden], .cm-problems-lane[hidden]": { display: "none" },
    ".cm-problems-chip span": { display: "flex", alignItems: "center", gap: "5px" },
    ".cm-problems-chip svg": { width: "15px", height: "15px" },
    ".cm-problems-chip .errors": { color: "var(--error)" },
    ".cm-problems-chip .warnings": { color: "var(--warning, #e5b94a)" },
    ".cm-problems-chip .none": { color: "#9a9da3" },
    ".cm-problems-chip button": { display: "grid", placeItems: "center", width: "22px", height: "22px", padding: 0, border: 0, borderRadius: "6px", background: "none", color: "var(--text-dim)", cursor: "pointer" },
    ".cm-problems-chip button:hover": { backgroundColor: "var(--hover)", color: "var(--text)" },
    ".cm-problems-lane": { position: "absolute", top: 0, right: 0, bottom: 0, width: "16px", zIndex: 4, pointerEvents: "none", borderLeft: "1px solid #ffffff0a" },
    ".cm-problems-lane .tick": { position: "absolute", left: "3px", right: "3px", height: "8px", padding: 0, border: 0, borderRadius: "3px", boxShadow: "0 0 0 1px #0006", pointerEvents: "auto", cursor: "pointer" },
    ".cm-problems-lane .tick.error": { backgroundColor: "var(--error)" },
    ".cm-problems-lane .tick.warning": { backgroundColor: "var(--warning, #e5b94a)" },
    ".cm-problems-lane .here": { position: "absolute", left: 0, right: 0, height: "2px", backgroundColor: "#ffffff55" },
  }),
];
