/** The changes of a merge inside an editor: where each one is, what was decided, and its colors. */
import { invertedEffects, isolateHistory } from "@codemirror/commands";
import { presentableDiff } from "@codemirror/merge";
import { type EditorState, StateEffect, StateField, type Range as Span, RangeSet, type Text, type TransactionSpec } from "@codemirror/state";
import { Decoration, EditorView, GutterMarker, gutterLineClass } from "@codemirror/view";
import type { Region, Side } from "./merge3";

export type Choice = "open" | "applied" | "ignored";
/** `from`..`to` are offsets in this editor, from the start of a line to the start of another. */
export type Mark = { from: number; to: number; left: Choice; right: Choice; region: Region };

export const touches = (region: Region, side: Side) => region.source === side || region.source === "same" || region.source === "conflict";
export const settled = (m: Mark) => m.left !== "open" && m.right !== "open";

export const setMarks = StateEffect.define<Mark[]>();
export const marks = StateField.define<Mark[]>({
  create: () => [],
  update(value, tr) {
    let next = value;
    if (tr.docChanged) next = value.map((m) => ({ ...m, from: tr.changes.mapPos(m.from, -1), to: tr.changes.mapPos(m.to, -1) }));
    for (const e of tr.effects) if (e.is(setMarks)) next = e.value;
    return next;
  },
});
/** Undo brings back the decisions together with the text. */
export const undoMarks = invertedEffects.of((tr) =>
  tr.docChanged || tr.effects.some((e) => e.is(setMarks)) ? [setMarks.of(tr.startState.field(marks))] : []
);

/** The offset where a line starts; past the last line, the end. */
export const offset = (doc: Text, line: number) => (line >= doc.lines ? doc.length : doc.line(line + 1).from);
export const sideText = (doc: Text, { from, to }: { from: number; to: number }) => doc.sliceString(offset(doc, from), offset(doc, to));

/** The class of each line of a change. */
function each(state: EditorState, m: Mark, done: boolean, add: (from: number, name: string) => void) {
  const name = `merge-${m.region.tone}${done ? " merge-done" : ""}`;
  if (m.from === m.to) return add(state.doc.lineAt(m.from).from, `merge-at ${name}`);
  for (let at = m.from; at < m.to; ) {
    const line = state.doc.lineAt(at);
    add(line.from, `merge-line ${name}${at === m.from ? " merge-first" : ""}${line.to + 1 >= m.to ? " merge-last" : ""}`);
    at = line.to + 1;
  }
}

class Tint extends GutterMarker {
  constructor(readonly elementClass: string) {
    super();
  }
  eq(other: Tint) {
    return other.elementClass === this.elementClass;
  }
}

/** Colors the changes. In a side column, also the words that differ from the common ancestor. */
export function paint(side?: Side, base?: Text) {
  const lines = EditorView.decorations.compute([marks, "doc"], (state: EditorState) => {
    const found: Span<Decoration>[] = [];
    for (const m of state.field(marks)) {
      if (side && !touches(m.region, side)) continue;
      const done = side ? m[side] !== "open" : settled(m);
      const name = `merge-${m.region.tone}${done ? " merge-done" : ""}`;
      each(state, m, done, (from, line) => found.push(Decoration.line({ class: line }).range(from)));
      if (!base || done || m.region.base.from === m.region.base.to) continue;
      const text = state.sliceDoc(m.from, m.to);
      const words = presentableDiff(sideText(base, m.region.base), text).filter((c) => c.toB > c.fromB);
      // A block that was written anew has nothing worth pointing at.
      if (words.reduce((sum, c) => sum + c.toB - c.fromB, 0) > text.length * 0.75) continue;
      for (const c of words) found.push(Decoration.mark({ class: `merge-word ${name}` }).range(m.from + c.fromB, m.from + c.toB));
    }
    return Decoration.set(found, true);
  });
  // The line numbers take the color of their line, so a band runs on without a gap.
  const numbers = gutterLineClass.compute([marks, "doc"], (state) => {
    const found: Span<GutterMarker>[] = [];
    for (const m of state.field(marks)) {
      if (side && !touches(m.region, side)) continue;
      each(state, m, side ? m[side] !== "open" : settled(m), (from, name) => found.push(new Tint(name).range(from)));
    }
    return RangeSet.of(found, true);
  });
  return [lines, numbers];
}

export const start = (regions: Region[], doc: Text, key: "base" | Side) =>
  regions.map((region): Mark => ({
    region,
    from: offset(doc, region[key].from),
    to: offset(doc, region[key].to),
    left: touches(region, "left") ? "open" : "ignored",
    right: touches(region, "right") ? "open" : "ignored",
  }));

export type Sides = Record<Side, Text>;
export type Op = { index: number; side: Side; action: "applied" | "ignored" };

/** What Apply non-conflicting changes takes from these sides. */
export const plain = (list: Mark[], sides: Side[]): Op[] =>
  list.flatMap((m, index) => {
    const side = sides.find((s) => m.region.source === s || m.region.source === "same");
    return side && !settled(m) ? [{ index, side, action: "applied" as const }] : [];
  });

/** One edit of the result for any number of decisions, so one undo takes them all back. */
export function decide(state: EditorState, sides: Sides, ops: Op[]): TransactionSpec {
  const next = state.field(marks).map((m) => ({ ...m }));
  const changes: { from: number; to: number; insert: string }[] = [];
  const sizes = new Map<number, number>();
  for (const { index, side, action } of ops) {
    const m = next[index];
    const other = side === "left" ? "right" : "left";
    if (m[side] !== "open") continue;
    if (action === "applied") {
      // Both sides of a conflict can be taken: the second goes below the first.
      const after = m[other] === "applied";
      const from = after ? m.to : m.from;
      // The user may have joined the lines around it.
      const joined = from > 0 && state.sliceDoc(from - 1, from) !== "\n" ? "\n" : "";
      const insert = joined + sideText(sides[side], m.region[side]);
      changes.push({ from, to: m.to, insert });
      sizes.set(index, (after ? m.to - m.from : 0) + insert.length);
    }
    m[side] = action;
    // Both sides made the same change: one decision is enough.
    if (m.region.source === "same") m[other] = action;
  }
  const set = state.changes(changes);
  next.forEach((m, i) => {
    const size = sizes.get(i);
    m.from = set.mapPos(m.from, -1);
    m.to = size === undefined ? set.mapPos(m.to, -1) : m.from + size;
  });
  return { changes: set, effects: setMarks.of(next), annotations: isolateHistory.of("full"), userEvent: "input.merge" };
}

/** The result becomes one side, whole. */
export function acceptAll(state: EditorState, sides: Sides, side: Side): TransactionSpec {
  const doc = sides[side];
  const next = state.field(marks).map((m): Mark => ({
    region: m.region,
    from: offset(doc, m.region[side].from),
    to: offset(doc, m.region[side].to),
    left: side === "left" ? "applied" : "ignored",
    right: side === "right" ? "applied" : "ignored",
  }));
  return {
    changes: { from: 0, to: state.doc.length, insert: doc },
    effects: setMarks.of(next),
    annotations: isolateHistory.of("full"),
    userEvent: "input.merge",
  };
}
