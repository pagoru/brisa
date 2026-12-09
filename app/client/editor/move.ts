/** Move the statement (a line with the block under it) up or down, WebStorm style. */
import { moveLineDown, moveLineUp } from "@codemirror/commands";
import { EditorSelection } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import { moveBlock } from "./indent";

function statement(direction: -1 | 1, fallback: Command): Command {
  return (view) => {
    const { state } = view;
    const main = state.selection.main;
    if (state.selection.ranges.length > 1 || state.doc.lineAt(main.from).number !== state.doc.lineAt(main.to).number) return fallback(view);
    const at = state.doc.lineAt(main.head);
    const lines = state.doc.sliceString(0).split(state.lineBreak);
    const moved = moveBlock(lines, at.number - 1, direction, state.tabSize);
    if (!moved) return true;
    const from = state.doc.line(moved.first + 1).from;
    const to = state.doc.line(moved.last + 1).to;
    // Keep the caret at the same spot inside the moved line.
    const offset = main.head - at.from;
    const before = moved.text.slice(0, moved.start).join(state.lineBreak).length + (moved.start ? state.lineBreak.length : 0);
    const caret = from + before + offset;
    view.dispatch({
      changes: { from, to, insert: moved.text.join(state.lineBreak) },
      selection: EditorSelection.cursor(caret),
      scrollIntoView: true,
      userEvent: "move.line",
    });
    return true;
  };
}

export const moveStatementUp = statement(-1, moveLineUp);
export const moveStatementDown = statement(1, moveLineDown);
