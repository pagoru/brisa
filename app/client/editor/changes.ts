/**
 * Change markers in the gutter, like WebStorm: a green bar for added lines, a blue bar for modified
 * ones and a gray tick where lines were removed. The text is compared with the file as it is in git
 * HEAD (`setBase`), in the browser, so the markers follow every keystroke. Pointing at a marker shows
 * the change and a Rollback button, and a click keeps them open. Docs: docs/change-markers.md.
 */
import { RangeSet, StateEffect, StateField, type Extension, type Text } from "@codemirror/state";
import { EditorView, gutter, GutterMarker, showTooltip, ViewPlugin, type BlockInfo, type Tooltip } from "@codemirror/view";
import { isTyping, whenQuiet } from "../typing";
import { hunkAt, kindOf, lineDiff, sameHunk, splitLines, type Hunk, type Marker } from "./lineDiff";

/** The change that is shown, at the line (0-based) pointed at. `pinned`: by a click, so it stays when the pointer leaves. */
type Open = { hunk: Hunk; line: number; pinned: boolean };
/** `marks` is `hunks` as gutter markers, kept: the gutter asks for them on every update, and a new file marks every line. */
type State = { base: string[] | null; hunks: Hunk[]; open: Open | null; marks: RangeSet<Bar> };

const setBase = StateEffect.define<string | null>();
const setHunks = StateEffect.define<Hunk[]>();
const setOpen = StateEffect.define<Open | null>();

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
      if (effect.is(setBase)) next = { ...next, base: effect.value === null ? null : splitLines(effect.value), hunks: [], open: null, marks: RangeSet.empty };
      else if (effect.is(setHunks)) next = { ...next, hunks: effect.value, marks: markers(effect.value, tr.newDoc) };
      else if (effect.is(setOpen)) next = { ...next, open: effect.value };
    }
    // The popup belongs to the text and the change it was opened on.
    const { open, hunks } = next;
    if (open && ((tr.docChanged && open === value.open) || !hunks.some((h) => sameHunk(h, open.hunk)))) next = { ...next, open: null };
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

/** A longer change is cut here: every line is an element. */
const MOST = 400;
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

function lines(kind: "old" | "new", all: string[]) {
  const rows = all.slice(0, MOST).map((text) => Object.assign(document.createElement("div"), { className: `cm-change-${kind}`, textContent: text || "\n" }));
  if (all.length > MOST) rows.push(Object.assign(document.createElement("div"), { className: "cm-change-more", textContent: `${count(all.length - MOST, "more line")}` }));
  return rows;
}

const popup = (open: Open, base: string[], doc: Text, hover: Hover): Tooltip => ({
  pos: doc.line(Math.min(open.line + 1, doc.lines)).from,
  above: false,
  create(view) {
    const { hunk } = open;
    const kind = kindOf(hunk);
    const old = base.slice(hunk.oldFrom, hunk.oldTo);
    const now = Array.from({ length: hunk.to - hunk.from }, (_, i) => doc.line(hunk.from + 1 + i).text);
    const dom = document.createElement("div");
    dom.className = "cm-change-popup";
    dom.onmouseenter = () => hover.stay();
    dom.onmouseleave = () => hover.leave(view);
    const bar = dom.appendChild(document.createElement("div"));
    bar.className = "cm-change-popup-bar";
    const title = bar.appendChild(document.createElement("span"));
    title.textContent = kind === "added" ? `${count(hunk.to - hunk.from, "new line")} since the last commit`
      : kind === "deleted" ? `${count(old.length, "line")} removed since the last commit`
      : "Changed since the last commit";
    const button = bar.appendChild(document.createElement("button"));
    button.textContent = "Rollback";
    button.onmousedown = (e) => {
      e.preventDefault();
      // Compared again: the text may have moved on since the popup opened.
      const fresh = compare(base, view).find((h) => h.oldFrom === hunk.oldFrom && h.oldTo === hunk.oldTo);
      if (fresh) rollback(view, fresh);
    };
    // The new lines are on screen already, so they are only shown beside what they replace.
    if (kind !== "added") {
      const code = dom.appendChild(document.createElement("div"));
      code.className = "cm-change-code";
      code.style.tabSize = String(view.state.tabSize);
      const rows = code.appendChild(document.createElement("div"));
      rows.append(...lines("old", old), ...(kind === "modified" ? lines("new", now) : []));
    }
    return {
      dom,
      // Beside the gutters, however far the text is scrolled sideways. CodeMirror hides what starts any further left.
      getCoords: (pos) => {
        const block = view.lineBlockAt(pos);
        const left = view.dom.querySelector(".cm-gutters")?.getBoundingClientRect().right ?? view.contentDOM.getBoundingClientRect().left;
        return { left, right: left, top: view.documentTop + block.top * view.scaleY, bottom: view.documentTop + block.bottom * view.scaleY };
      },
    };
  },
});

const popups = (hover: Hover) =>
  StateField.define<readonly Tooltip[]>({
    create: () => [],
    update(value, tr) {
      const { open, base } = tr.state.field(field);
      const before = tr.startState.field(field).open;
      if (open === before) return value;
      if (!open) return [];
      // A click only pins what is shown already.
      if (before && sameHunk(before.hunk, open.hunk) && before.line === open.line && !tr.docChanged) return value;
      return [popup(open, base ?? [], tr.state.doc, hover)];
    },
    provide: (f) => showTooltip.computeN([f], (s) => s.field(f)),
  });

/** How long the pointer has to rest on a marker, and how long it may be on its way to the popup. */
const REST = 200;
const TRAVEL = 300;

const textSelected = () => {
  const selection = getSelection();
  const node = selection?.isCollapsed ? null : selection?.anchorNode;
  return !!(node instanceof Element ? node : node?.parentElement)?.closest(".cm-change-popup");
};

/** Opens and closes the popup of one editor as the pointer moves. */
class Hover {
  private opening: ReturnType<typeof setTimeout> | undefined;
  private closing: ReturnType<typeof setTimeout> | undefined;
  /** The change the pointer rests on, before it opens. */
  private next?: Hunk;
  /** Whether the pointer is on a marker. */
  private over = false;
  /** Closed by hand with the pointer still on it: it does not open again until the pointer has left. */
  private refused?: Hunk;

  stay() {
    clearTimeout(this.closing);
  }

  point(view: EditorView, hunk: Hunk, line: number) {
    this.over = true;
    const { open } = view.state.field(field);
    if (this.refused && !sameHunk(this.refused, hunk)) this.refused = undefined;
    if (open?.pinned || this.refused) return;
    if (open && sameHunk(open.hunk, hunk)) return this.forget(), this.stay();
    if (open) this.close(view, TRAVEL);
    if (this.next && sameHunk(this.next, hunk)) return;
    this.forget();
    this.next = hunk;
    this.opening = setTimeout(() => {
      this.forget();
      if (!view.state.field(field).hunks.some((h) => sameHunk(h, hunk))) return;
      this.stay();
      view.dispatch({ effects: setOpen.of({ hunk, line, pinned: false }) });
    }, REST);
  }

  leave(view: EditorView) {
    this.forget();
    this.over = false;
    this.refused = undefined;
    this.close(view, TRAVEL);
  }

  click(view: EditorView, hunk: Hunk, line: number) {
    this.forget();
    this.stay();
    this.over = true;
    const { open } = view.state.field(field);
    const shown = open && sameHunk(open.hunk, hunk) ? open : undefined;
    if (shown?.pinned) return this.dismiss(view);
    view.dispatch({ effects: setOpen.of({ hunk, line: shown?.line ?? line, pinned: true }) });
  }

  dismiss(view: EditorView) {
    this.forget();
    const { open } = view.state.field(field);
    this.refused = this.over ? open?.hunk : undefined;
    if (open) view.dispatch({ effects: setOpen.of(null) });
  }

  destroy() {
    this.forget();
    this.stay();
  }

  private forget() {
    clearTimeout(this.opening);
    this.next = undefined;
  }

  private close(view: EditorView, after: number) {
    clearTimeout(this.closing);
    this.closing = setTimeout(() => {
      const { open } = view.state.field(field);
      // Text of it is being selected, or is selected to be copied.
      if (open && !open.pinned && !textSelected()) view.dispatch({ effects: setOpen.of(null) });
    }, after);
  }
}

/** What closes the popup from anywhere in the window. */
const closers = (hover: Hover) =>
  ViewPlugin.define((view) => {
    const isOpen = () => !!view.state.field(field).open;
    const onDown = (e: MouseEvent) => {
      if (!isOpen() || !(e.target instanceof Element) || e.target.closest(".cm-change-popup")) return;
      // The markers have their own click.
      if (!view.dom.querySelector(".cm-changes")?.contains(e.target)) hover.dismiss(view);
    };
    const onKey = (e: KeyboardEvent) => void (e.key === "Escape" && isOpen() && hover.dismiss(view));
    // The marker moves away from under the pointer.
    const onScroll = () => void (isOpen() && !view.state.field(field).open!.pinned && hover.leave(view));
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    view.scrollDOM.addEventListener("scroll", onScroll);
    return {
      destroy() {
        document.removeEventListener("mousedown", onDown, true);
        document.removeEventListener("keydown", onKey, true);
        view.scrollDOM.removeEventListener("scroll", onScroll);
        hover.destroy();
      },
    };
  });

/** The change whose marker is at a point of the gutter. */
function pointed(view: EditorView, block: BlockInfo, event: MouseEvent) {
  const { doc } = view.state;
  const line = doc.lineAt(block.from).number - 1;
  const low = event.clientY > view.documentTop + block.bottom * view.scaleY - 7;
  const hunk = hunkAt(view.state.field(field).hunks, line, doc.lines, low);
  return hunk && { hunk, line };
}

const theme = EditorView.baseTheme({
  // No margins: the active line highlight runs unbroken through this column, and the bars are drawn
  // inside the elements, overlapping by half a pixel so adjacent lines join into one bar.
  // The column is wider than the bars, so that they are easy to point at.
  ".cm-changes": { width: "12px", cursor: "pointer" },
  ".cm-changes .cm-gutterElement": { padding: "0", position: "relative", overflow: "visible" },
  ".cm-change": { position: "absolute", top: "-0.5px", bottom: "-0.5px", left: "3px", right: "5px", transition: "right 0.1s" },
  ".cm-changes:hover .cm-change": { right: "3px" },
  ".cm-change-top": { borderTopLeftRadius: "2px", borderTopRightRadius: "2px", top: "0" },
  ".cm-change-bottom": { borderBottomLeftRadius: "2px", borderBottomRightRadius: "2px", bottom: "0" },
  ".cm-change-both": { borderRadius: "2px", top: "0", bottom: "0" },
  ".cm-change-added": { backgroundColor: "#5b9b4a" },
  ".cm-change-modified": { backgroundColor: "#4f8fd6" },
  ".cm-change.cm-change-deleted": {
    top: "-5px",
    bottom: "auto",
    left: "3px",
    right: "2px",
    height: "10px",
    background: "#868a91",
    clipPath: "polygon(0 0, 100% 50%, 0 100%)",
  },
  ".cm-change.cm-change-tail": { top: "auto", bottom: "-5px" },
  ".cm-change-popup": {
    display: "flex",
    flexDirection: "column",
    boxSizing: "border-box",
    minWidth: "240px",
    maxWidth: "min(720px, 80vw)",
    color: "var(--text)",
    boxShadow: "0 6px 20px rgba(0,0,0,0.4)",
    font: "12px/1.45 var(--font-ui)",
    overflow: "hidden",
  },
  ".cm-change-popup-bar": { display: "flex", flex: "none", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "4px 8px" },
  ".cm-change-popup button": {
    font: "inherit",
    color: "inherit",
    background: "var(--hover)",
    border: "1px solid var(--border)",
    borderRadius: "4px",
    padding: "1px 8px",
    cursor: "pointer",
  },
  ".cm-change-code": {
    minHeight: "0",
    maxHeight: "min(320px, 50vh)",
    overflow: "auto",
    overscrollBehavior: "contain",
    borderTop: "1px solid var(--border)",
    fontFamily: "var(--font-code)",
    whiteSpace: "pre",
    userSelect: "text",
    WebkitUserSelect: "text",
  },
  // As wide as its longest line, so that the colors reach its end.
  ".cm-change-code > div": { width: "max-content", minWidth: "100%" },
  ".cm-change-code > div > div": { padding: "0 10px 0 22px", position: "relative" },
  ".cm-change-old": { background: "var(--diff-removed)" },
  ".cm-change-new": { background: "var(--diff-added)" },
  // Not text, so a copy has the code alone.
  ".cm-change-old::before": { content: "'-'", position: "absolute", left: "8px" },
  ".cm-change-new::before": { content: "'+'", position: "absolute", left: "8px" },
  ".cm-change-more": { color: "var(--text-dim)" },
});

/** Line ranges this big need a pause in typing before they are compared. */
const CHEAP = 250_000;

export function changeMarkers(): { extension: Extension; setBase: (view: EditorView, text: string | null) => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const key = `changes:${Math.random()}`;
  let last: string | null = null;
  const hover = new Hover();
  const run = (view: EditorView) => {
    const { base, hunks, marks } = view.state.field(field);
    const next = compare(base, view);
    // Typing inside a changed line leaves the markers as they are: no redraw.
    const same = next.length === hunks.length && next.every((h, i) => sameHunk(h, hunks[i]));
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
    popups(hover),
    closers(hover),
    theme,
    gutter({
      class: "cm-changes",
      markers: (view) => view.state.field(field).marks,
      initialSpacer: () => bars.added[0],
      domEventHandlers: {
        mousedown(view, block, event) {
          const at = pointed(view, block, event as MouseEvent);
          if (at) hover.click(view, at.hunk, at.line);
          return !!at;
        },
        mousemove(view, block, event) {
          const at = pointed(view, block, event as MouseEvent);
          // Not while something is dragged over it.
          if (at && !(event as MouseEvent).buttons) hover.point(view, at.hunk, at.line);
          else hover.leave(view);
          return false;
        },
        mouseleave: (view) => (hover.leave(view), false),
      },
    }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) schedule(update.view);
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
