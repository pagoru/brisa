/** Dotted indent guides. The guide around the caret's block is brighter, which also shows tag scope in JSX and HTML. */
import { indentUnit } from "@codemirror/language";
import { EditorState, type Range } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { indentColumns, isBlank, startsWithCloser } from "./indent";

const LINE_PADDING = 6;

function unitColumns(state: EditorState): number {
  const tab = state.tabSize;
  const unit = state.facet(indentUnit);
  return Math.max(1, indentColumns(unit, tab) || unit.length);
}

/** Indentation of a blank line, taken from the nearest text lines around it. */
function inferred(lines: (n: number) => string, count: number, n: number, tab: number): number {
  let above = 0;
  let below = 0;
  for (let k = n - 1, s = 0; k >= 1 && s < 200; k--, s++) if (!isBlank(lines(k))) { above = indentColumns(lines(k), tab); break; }
  for (let k = n + 1, s = 0; k <= count && s < 200; k++, s++) if (!isBlank(lines(k))) { below = indentColumns(lines(k), tab); break; }
  return Math.min(above, below);
}

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const doc = state.doc;
  const tab = state.tabSize;
  const step = unitColumns(state);
  const text = (n: number) => doc.line(n).text;
  const cols = (n: number) => (isBlank(text(n)) ? inferred(text, doc.lines, n, tab) : indentColumns(text(n), tab));

  // The caret's block: which guide column, and which lines it covers.
  let active: { column: number; from: number; to: number } | undefined;
  const caret = doc.lineAt(state.selection.main.head).number;
  const at = cols(caret);
  let next = caret + 1;
  while (next <= doc.lines && isBlank(text(next))) next++;
  const opener = !isBlank(text(caret)) && next <= doc.lines && indentColumns(text(next), tab) > at;
  const column = opener || startsWithCloser(text(caret)) ? Math.floor(at / step) * step : Math.floor((at - 1) / step) * step;
  if (at > 0 && column >= 0) {
    // Bounded scan over lines so a huge block stays cheap. Reads the lines it needs, no copy of the file.
    const limit = 3000;
    const inside = (n: number) => isBlank(text(n)) || indentColumns(text(n), tab) > column;
    let a = caret;
    for (let steps = 0; a > 1 && inside(a - 1) && steps < limit; steps++) a--;
    let b = caret;
    for (let steps = 0; b < doc.lines && inside(b + 1) && steps < limit; steps++) b++;
    active = { column, from: a, to: b };
  }

  const out: Range<Decoration>[] = [];
  let last = 0;
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = doc.lineAt(pos);
      pos = line.to + 1;
      if (line.number <= last) continue;
      last = line.number;
      const width = cols(line.number);
      if (width <= 0) continue;
      const layers: string[] = [];
      const places: string[] = [];
      for (let c = 0; c < width; c += step) {
        const on = active && c === active.column && line.number >= active.from && line.number <= active.to;
        layers.push(`repeating-linear-gradient(to bottom, var(${on ? "--guide-active" : "--guide"}) 0 1px, transparent 1px 3px)`);
        places.push(`calc(${LINE_PADDING}px + ${c}ch) 0`);
        // The active guide is drawn above the others.
        if (on) { layers.unshift(layers.pop()!); places.unshift(places.pop()!); }
      }
      const style = `background-image:${layers.join(",")};background-position:${places.join(",")};background-size:1px 100%;background-repeat:no-repeat`;
      out.push(Decoration.line({ attributes: { style } }).range(line.from));
    }
  }
  return Decoration.set(out, true);
}

export const indentGuides = [
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(update: ViewUpdate) {
        // Moving along a line leaves the caret's block as it is.
        const line = (state: EditorState) => state.doc.lineAt(state.selection.main.head).number;
        const moved = update.selectionSet && line(update.state) !== line(update.startState);
        if (update.docChanged || moved || update.viewportChanged || update.geometryChanged) this.decorations = build(update.view);
      }
    },
    { decorations: (v) => v.decorations },
  ),
  EditorView.theme({
    "&": { "--guide": "color-mix(in srgb, var(--editor-text) 16%, transparent)", "--guide-active": "color-mix(in srgb, var(--editor-text) 55%, transparent)" },
  }),
];
