/**
 * Change markers in the gutter, like WebStorm: a green bar for added lines, a blue bar for modified
 * ones and a red tick where lines were removed. The text is compared with the file as it is in git
 * HEAD (`setBase`), in the browser, so the markers follow every keystroke. Clicking a marker shows the
 * old lines and a Rollback button. Docs: docs/change-markers.md.
 */
import { RangeSet, StateEffect, StateField, type Extension, type Text } from "@codemirror/state";
import { EditorView, gutter, GutterMarker, showTooltip, type Tooltip } from "@codemirror/view";
import { isTyping, whenQuiet } from "../typing";
import { kindOf, lineDiff, splitLines, type Hunk, type Marker } from "./lineDiff";

/** `marks` is `hunks` as gutter markers, kept: the gutter asks for them on every update, and a new file marks every line. */
type State = { base: string[] | null; hunks: Hunk[]; open: Hunk | null; marks: RangeSet<Bar> };

const setBase = StateEffect.define<string | null>();
const setHunks = StateEffect.define<Hunk[]>();
const setOpen = StateEffect.define<Hunk | null>();

const compare = (base: string[] | null, view: EditorView) =>
  base ? lineDiff(base, splitLines(view.state.sliceDoc())) : [];

class Bar extends GutterMarker {
  /** Where the line sits in its hunk: only the outer ends are rounded, so the bar stays one piece. */
  constructor(readonly kind: Marker, readonly edge: "" | "top" | "bottom" | "both" = "") {
    super();
  }
  eq(other: Bar) {
    return other.kind === this.kind && other.edge === this.edge;
  }
  toDOM() {
    return Object.assign(document.createElement("div"), {
      className: `cm-change cm-change-${this.kind}${this.edge ? ` cm-change-${this.edge}` : ""}`,
    });
  }
}
const edges = ["", "top", "bottom", "both"] as const;
const bar = (kind: "added" | "modified") => edges.map((edge) => new Bar(kind, edge));
const bars = { added: bar("added"), modified: bar("modified"), deleted: new Bar("deleted") };
/** A tick under the last line, for lines removed at the very end. */
const tail = new Bar("deleted");
tail.toDOM = () => Object.assign(document.createElement("div"), { className: "cm-change cm-change-deleted cm-change-tail" });

const field = StateField.define<State>({
  create: () => ({ base: null, hunks: [], open: null, marks: RangeSet.empty }),
  update(value, tr) {
    // Moved with the text until the next comparison.
    let next = tr.docChanged ? { ...value, marks: value.marks.map(tr.changes) } : value;
    for (const effect of tr.effects) {
      if (effect.is(setBase)) next = { ...next, base: effect.value === null ? null : splitLines(effect.value), hunks: [], marks: RangeSet.empty };
      else if (effect.is(setHunks)) next = { ...next, hunks: effect.value, marks: markers(effect.value, tr.newDoc) };
      else if (effect.is(setOpen)) next = { ...next, open: effect.value };
    }
    // The popup belongs to the text it was opened on.
    if (tr.docChanged && next.open === value.open && next.open) next = { ...next, open: null };
    return next;
  },
});

function markers(hunks: Hunk[], doc: Text): RangeSet<Bar> {
  const at = new Map<number, Bar>();
  for (const hunk of hunks) {
    const kind = kindOf(hunk);
    if (kind === "deleted") {
      // The tick sits on the line that followed the removed ones.
      const line = hunk.from + 1;
      if (line > doc.lines) at.set(doc.lines, at.get(doc.lines) ?? tail);
      else if (!at.has(line)) at.set(line, bars.deleted);
      continue;
    }
    const last = Math.min(hunk.to, doc.lines);
    for (let line = hunk.from + 1; line <= last; line++) {
      const edge = (line === hunk.from + 1 ? 1 : 0) + (line === last ? 2 : 0);
      at.set(line, bars[kind][edge]);
    }
  }
  return RangeSet.of(
    [...at].sort((a, b) => a[0] - b[0]).map(([line, bar]) => bar.range(doc.line(line).from)),
  );
}

/** Puts the old lines of a hunk back. */
function rollback(view: EditorView, hunk: Hunk) {
  const state = view.state.field(field);
  const doc = view.state.doc;
  const nl = view.state.lineBreak;
  const old = (state.base ?? []).slice(hunk.oldFrom, hunk.oldTo);
  const text = old.join(nl);
  let from: number;
  let to: number;
  let insert = text;
  if (hunk.to > hunk.from) {
    from = doc.line(hunk.from + 1).from;
    to = doc.line(hunk.to).to;
    if (old.length === 0) {
      // Added lines: remove them with one line break.
      if (hunk.to < doc.lines) to += nl.length;
      else if (hunk.from > 0) from -= nl.length;
    }
  } else if (hunk.from < doc.lines) {
    from = to = doc.line(hunk.from + 1).from;
    insert = text + nl;
  } else {
    from = to = doc.length;
    insert = nl + text;
  }
  view.dispatch({ changes: { from, to, insert }, effects: setOpen.of(null) });
}

function popup(hunk: Hunk, state: State): Tooltip {
  return {
    pos: 0,
    above: false,
    create(view) {
      const dom = document.createElement("div");
      dom.className = "cm-change-popup";
      const old = (state.base ?? []).slice(hunk.oldFrom, hunk.oldTo);
      const bar = dom.appendChild(document.createElement("div"));
      bar.className = "cm-change-popup-bar";
      const title = bar.appendChild(document.createElement("span"));
      title.textContent = old.length ? "Changed from git HEAD" : "Added since git HEAD";
      const button = bar.appendChild(document.createElement("button"));
      button.textContent = "Rollback";
      button.onmousedown = (e) => {
        e.preventDefault();
        // Compared again: the text may have moved on since the popup opened.
        const fresh = compare(state.base, view).find((h) => h.oldFrom === hunk.oldFrom && h.oldTo === hunk.oldTo);
        if (fresh) rollback(view, fresh);
      };
      if (old.length) {
        const code = dom.appendChild(document.createElement("pre"));
        code.textContent = old.join("\n");
      }
      return { dom, offset: { x: 0, y: 0 } };
    },
  };
}

const popups = StateField.define<readonly Tooltip[]>({
  create: () => [],
  update(value, tr) {
    const state = tr.state.field(field);
    const before = tr.startState.field(field);
    if (state.open === before.open && !tr.docChanged) return value;
    if (!state.open) return [];
    const line = tr.state.doc.line(Math.min(Math.max(state.open.to, state.open.from + 1), tr.state.doc.lines));
    return [{ ...popup(state.open, state), pos: line.to }];
  },
  provide: (f) => showTooltip.computeN([f], (s) => s.field(f)),
});

const theme = EditorView.baseTheme({
  // No margins: the active line highlight runs unbroken through this column, and the bars are drawn
  // inside the elements, overlapping by half a pixel so adjacent lines join into one bar.
  ".cm-changes": { width: "8px", cursor: "pointer" },
  ".cm-changes .cm-gutterElement": { padding: "0", position: "relative", overflow: "visible" },
  ".cm-change": { position: "absolute", top: "-0.5px", bottom: "-0.5px", left: "2px", right: "2px" },
  ".cm-change-top": { borderTopLeftRadius: "2px", borderTopRightRadius: "2px", top: "0" },
  ".cm-change-bottom": { borderBottomLeftRadius: "2px", borderBottomRightRadius: "2px", bottom: "0" },
  ".cm-change-both": { borderRadius: "2px", top: "0", bottom: "0" },
  ".cm-change-added": { backgroundColor: "#5b9b4a" },
  ".cm-change-modified": { backgroundColor: "#4f8fd6" },
  ".cm-change-deleted": {
    top: "-4px",
    bottom: "auto",
    left: "2px",
    right: "0",
    height: "8px",
    background: "#d65353",
    clipPath: "polygon(0 0, 100% 50%, 0 100%)",
  },
  ".cm-change-tail": { top: "auto", bottom: "-4px" },
  ".cm-change-popup": {
    minWidth: "240px",
    maxWidth: "min(720px, 80vw)",
    background: "var(--island, #2b2d30)",
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: "6px",
    boxShadow: "0 6px 20px rgba(0,0,0,0.4)",
    fontSize: "12px",
    overflow: "hidden",
  },
  ".cm-change-popup-bar": { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "4px 8px" },
  ".cm-change-popup button": {
    font: "inherit",
    color: "inherit",
    background: "rgba(255,255,255,0.08)",
    border: "1px solid rgba(255,255,255,0.15)",
    borderRadius: "4px",
    padding: "1px 8px",
    cursor: "pointer",
  },
  ".cm-change-popup pre": {
    margin: "0",
    padding: "4px 8px",
    maxHeight: "240px",
    overflow: "auto",
    background: "rgba(214,83,83,0.12)",
    fontFamily: "var(--font-mono, monospace)",
  },
});

/** Line ranges this big need a pause in typing before they are compared. */
const CHEAP = 250_000;

export function changeMarkers(): { extension: Extension; setBase: (view: EditorView, text: string | null) => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const key = `changes:${Math.random()}`;
  let last: string | null = null;
  const run = (view: EditorView) => {
    const { base, hunks, marks } = view.state.field(field);
    const next = compare(base, view);
    // Typing inside a changed line leaves the markers as they are: no redraw.
    const same = next.length === hunks.length && next.every((h, i) => h.from === hunks[i].from && h.to === hunks[i].to && h.oldFrom === hunks[i].oldFrom && h.oldTo === hunks[i].oldTo);
    // The kept markers moved with the edits since, which can lose one that has to come back.
    if (!same || !RangeSet.eq([marks], [markers(next, view.state.doc)])) view.dispatch({ effects: setHunks.of(next) });
  };
  const schedule = (view: EditorView) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const { base } = view.state.field(field);
      const cells = (base?.length ?? 0) * view.state.doc.lines;
      // A big file compares after the pause, so typing never waits for it.
      if (isTyping() && cells > CHEAP) whenQuiet(key, () => run(view));
      else run(view);
    }, 120);
  };
  const extension: Extension = [
    field,
    popups,
    theme,
    gutter({
      class: "cm-changes",
      markers: (view) => view.state.field(field).marks,
      initialSpacer: () => bars.added[0],
      domEventHandlers: {
        mousedown(view, block) {
          const line = view.state.doc.lineAt(block.from).number - 1;
          const { hunks, open } = view.state.field(field);
          const hunk = hunks.find((h) => (h.to > h.from ? line >= h.from && line < h.to : line === h.from || (line === h.from - 1 && h.from >= view.state.doc.lines)));
          if (!hunk) return false;
          view.dispatch({ effects: setOpen.of(open && open.from === hunk.from && open.to === hunk.to ? null : hunk) });
          return true;
        },
      },
    }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) schedule(update.view);
    }),
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (event.key === "Escape" && view.state.field(field).open) {
          view.dispatch({ effects: setOpen.of(null) });
        }
        return false;
      },
    }),
  ];
  return {
    extension,
    setBase(view, text) {
      // Asked again on every file change, for every open file, and nearly always the same.
      if (text === last) return;
      last = text;
      view.dispatch({ effects: setBase.of(text) });
      run(view);
    },
  };
}
