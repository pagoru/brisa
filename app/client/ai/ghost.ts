/** The gray text after the cursor: its place, what typing does to it, and what is worth showing. No requests here. */
import { completionStatus } from "@codemirror/autocomplete";
import { StateEffect, StateField, type EditorState, type Transaction } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type Command } from "@codemirror/view";
import { fitting } from "./fits";

export type Ghost = { pos: number; text: string };

class GhostWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(other: GhostWidget) {
    return other.text === this.text;
  }
  toDOM() {
    const node = document.createElement("span");
    node.className = "cm-ghost";
    node.textContent = this.text;
    return node;
  }
}

export const showGhost = StateEffect.define<Ghost | null>();

/** Typing what the ghost says keeps the rest of it; any other change ends it. */
function typedInto(ghost: Ghost, tr: Transaction): Ghost | null {
  let typed: string | undefined;
  let changes = 0;
  tr.changes.iterChanges((from, to, _from, _to, inserted) => {
    changes++;
    if (from === ghost.pos && to === ghost.pos) typed = inserted.toString();
  });
  if (changes !== 1 || !typed || typed.length >= ghost.text.length || !ghost.text.startsWith(typed)) return null;
  return { pos: ghost.pos + typed.length, text: ghost.text.slice(typed.length) };
}

export const ghostField = StateField.define<Ghost | null>({
  create: () => null,
  update(ghost, tr) {
    for (const effect of tr.effects) if (effect.is(showGhost)) return effect.value;
    if (!ghost) return null;
    if (tr.docChanged) return typedInto(ghost, tr);
    return tr.selection ? null : ghost;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (ghost) =>
      ghost ? Decoration.set(Decoration.widget({ widget: new GhostWidget(ghost.text), side: 1 }).range(ghost.pos)) : Decoration.none),
});

/** Puts the ghost in the text. Not while the completion popup is open: there the key chooses from the list. */
export const acceptGhost: Command = ({ state, dispatch }) => {
  const ghost = state.field(ghostField, false);
  if (!ghost || completionStatus(state) === "active") return false;
  dispatch(state.update({
    changes: { from: ghost.pos, insert: ghost.text },
    selection: { anchor: ghost.pos + ghost.text.length },
    effects: showGhost.of(null),
    userEvent: "input.complete",
    scrollIntoView: true,
  }));
  return true;
};

export const dismissGhost: Command = ({ state, dispatch }) => {
  if (!state.field(ghostField, false)) return false;
  dispatch(state.update({ effects: showGhost.of(null) }));
  return true;
};

/** How much of the file the model reads, in characters. */
const BEFORE = 4000;
const AFTER = 1500;

/** The text around the cursor, or nothing where a completion would be in the way. */
export function gap(state: EditorState) {
  const { main, ranges } = state.selection;
  if (state.readOnly || !main.empty || ranges.length > 1) return;
  const line = state.doc.lineAt(main.head);
  // In the middle of code it would push the rest of the line around. Closing brackets are fine.
  if (!/^[\s)\]}>"'`;,]*$/.test(line.text.slice(main.head - line.from))) return;
  const prefix = state.sliceDoc(Math.max(0, main.head - BEFORE), main.head);
  return prefix.trim() ? { prefix, suffix: state.sliceDoc(main.head, main.head + AFTER) } : undefined;
}

/** The model's answer without blank ends or chat, and without what already follows the cursor. */
export function worthShowing(answer: string, { prefix, suffix, markdown }: { prefix: string; suffix: string; markdown?: boolean }) {
  // The model's own marks, such as <|cursor|>, end what it had to say.
  let text = answer.replace(/\r\n/g, "\n").replace(/<\|\w+\|>[\s\S]*/, "");
  // A Markdown fence in code is the model talking, and so is what comes after it.
  if (!markdown && !`${prefix}${suffix}`.includes("```")) text = text.replace(/^[ \t]*```[\s\S]*/m, "");
  text = fitting(text, prefix.replace(/\r\n/g, "\n"), suffix.replace(/\r\n/g, "\n")).trimEnd();
  const rest = suffix.split("\n")[0].trim();
  if (rest && text.endsWith(rest)) text = text.slice(0, -rest.length).trimEnd();
  return text.trim() ? text : "";
}
