/** A box around the part of the text that would run. The backend says which, with the code that runs it. */
import { StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { type EditorView, layer, RectangleMarker, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { dbOutline } from "@brisa/parts/database/api";

type Part = { from: number; to: number } | null;

/** What a run takes: the selection alone, or all of it with the place of the cursor. */
export function toRun(state: EditorState) {
  const { from, to, head, empty } = state.selection.main;
  return empty ? { text: state.doc.toString(), cursor: head, from: 0 } : { text: state.sliceDoc(from, to), cursor: null, from };
}

const found = StateEffect.define<Part>();
const part = StateField.define<Part>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(found)) return effect.value;
    // Until the answer for the new text comes.
    return value && tr.docChanged ? { from: tr.changes.mapPos(value.from, 1), to: tr.changes.mapPos(value.to, 1) } : value;
  },
});

/** One box, as wide as its widest line on screen. */
function box(view: EditorView) {
  const value = view.state.field(part);
  if (!value || value.to <= value.from) return [];
  let left = Infinity;
  let right = -Infinity;
  const { doc } = view.state;
  for (let at = Math.max(value.from, view.viewport.from); at <= Math.min(value.to, view.viewport.to);) {
    const line = doc.lineAt(at);
    const from = Math.max(line.from + (line.text.length - line.text.trimStart().length), value.from);
    const to = Math.min(line.to, value.to);
    const [start, end] = from < to ? [view.coordsAtPos(from, 1), view.coordsAtPos(to, -1)] : [];
    if (start && end) {
      left = Math.min(left, start.left);
      // Where long lines wrap, the first row may be the widest.
      right = Math.max(right, end.top > start.top + 2 ? view.contentDOM.getBoundingClientRect().right : end.right);
    }
    at = line.to + 1;
  }
  if (right < left) return [];
  const outer = view.scrollDOM.getBoundingClientRect();
  const x = (n: number) => (n - outer.left) / view.scaleX + view.scrollDOM.scrollLeft;
  const y = (n: number) => (n + view.documentTop - outer.top) / view.scaleY + view.scrollDOM.scrollTop;
  const top = y(view.lineBlockAt(value.from).top);
  return [new RectangleMarker("cm-db-run", x(left) - 3, top, x(right) - x(left) + 6, y(view.lineBlockAt(value.to).bottom) - top)];
}

const asks = ViewPlugin.fromClass(
  class {
    turn = 0;
    busy = false;
    constructor(view: EditorView) {
      void this.ask(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet) void this.ask(update.view);
    }
    /** One at a time; what changed in between is asked once at the end. */
    async ask(view: EditorView) {
      const turn = ++this.turn;
      if (this.busy) return;
      this.busy = true;
      const { text, cursor, from } = toRun(view.state);
      const answer = await dbOutline(text, cursor).catch(() => null);
      this.busy = false;
      if (this.turn < 0) return;
      if (turn !== this.turn) return void this.ask(view);
      view.dispatch({ effects: found.of(answer && { from: from + answer[0], to: from + answer[1] }) });
    }
    destroy() {
      this.turn = -1;
    }
  },
);

export const runOutline: Extension = [
  part,
  asks,
  layer({
    above: true,
    class: "cm-db-runs",
    markers: box,
    update: (update) => update.docChanged || update.viewportChanged || update.geometryChanged || update.startState.field(part) !== update.state.field(part),
  }),
];
