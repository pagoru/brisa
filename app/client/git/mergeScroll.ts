/** Keeps the three columns of the merge view on the same place of the file. */
import type { EditorView } from "@codemirror/view";
import { marks } from "./mergeState";

export type Views = { left: EditorView; center: EditorView; right: EditorView };

/** Top and bottom of a change, from the top of the document. */
export function extent(view: EditorView, m: { from: number; to: number }) {
  const top = view.lineBlockAt(m.from).top;
  if (m.from === m.to) return { top, bottom: top };
  const end = view.lineBlockAt(m.to);
  return { top, bottom: end.from === m.to ? end.top : end.bottom };
}

/** Scrolls the three columns so that the same place in the file is beside itself. */
export function follow(views: Views) {
  const list = Object.values(views);
  const expected = new Map<EditorView, number>();
  const stops = (view: EditorView) => [0, ...view.state.field(marks).flatMap((m) => Object.values(extent(view, m))), view.contentHeight];
  const sync = (from: EditorView) => {
    const el = from.scrollDOM;
    const share = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight);
    // The line compared moves from the top to the bottom of the view, so both ends meet.
    const at = el.scrollTop + share * el.clientHeight;
    const mine = stops(from);
    let i = mine.findIndex((y, n) => n > 0 && y >= at);
    if (i < 0) i = mine.length - 1;
    const part = mine[i] === mine[i - 1] ? 0 : (at - mine[i - 1]) / (mine[i] - mine[i - 1]);
    for (const view of list) {
      if (view === from) continue;
      const theirs = stops(view);
      const top = Math.round(theirs[i - 1] + part * (theirs[i] - theirs[i - 1]) - share * view.scrollDOM.clientHeight);
      const max = view.scrollDOM.scrollHeight - view.scrollDOM.clientHeight;
      const goal = Math.max(0, Math.min(max, top));
      if (Math.abs(view.scrollDOM.scrollTop - goal) < 1) continue;
      expected.set(view, goal);
      view.scrollDOM.scrollTop = goal;
    }
  };
  return (view: EditorView) => {
    const goal = expected.get(view);
    expected.delete(view);
    if (goal === undefined || Math.abs(view.scrollDOM.scrollTop - goal) > 1) sync(view);
  };
}
