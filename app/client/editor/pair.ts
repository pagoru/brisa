/**
 * Two editors on the same text, for the split view. Each change goes to the other one as it is made.
 * The first editor owns the undo history, so Undo in either pane walks back through one list of edits.
 */
import { redo, undo } from "@codemirror/commands";
import { Annotation, Prec, Transaction, type EditorState, type StateCommand, type TransactionSpec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";

/** Marks a change that came from the other pane, so it does not go back. */
const fromPartner = Annotation.define<boolean>();

const partners = new WeakMap<EditorView, EditorView>();
/** The first editor of a pair, by the second. */
const owners = new WeakMap<EditorView, EditorView>();

/** What to do in the other pane for the changes made in this one. */
export function relay(transactions: readonly Transaction[], start: EditorState, end: EditorState, other: EditorState): TransactionSpec | undefined {
  if (transactions.every((tr) => !tr.docChanged || tr.annotation(fromPartner))) return undefined;
  // A reload from disk stays one: not an edit, and not a step to undo.
  const remote = transactions.every((tr) => !tr.docChanged || tr.annotation(Transaction.remote));
  const annotations = [fromPartner.of(true), ...(remote ? [Transaction.remote.of(true), Transaction.addToHistory.of(false)] : [])];
  if (other.doc.eq(start.doc)) {
    const changes = transactions.map((tr) => tr.changes).reduce((all, next) => all.compose(next));
    return { changes, annotations };
  }
  // Never expected, but two panes with different text would save the wrong one.
  if (other.doc.eq(end.doc)) return undefined;
  return { changes: { from: 0, to: other.doc.length, insert: end.doc }, annotations };
}

/** Undo or redo in the second pane: runs in the first, which stays where it was, and shows the change here. */
function historyIn(view: EditorView, command: StateCommand) {
  const owner = owners.get(view);
  if (!owner) return false;
  const { selection } = owner.state;
  const place = owner.scrollSnapshot();
  command({
    state: owner.state,
    dispatch: (tr) => {
      owner.dispatch(tr);
      const scroll = place.map(tr.changes);
      owner.dispatch({ selection: selection.map(tr.changes), effects: scroll ? [scroll] : [] });
      let at = view.state.selection.main.head;
      tr.changes.iterChangedRanges((_, __, ___, to) => (at = to));
      view.dispatch({ selection: { anchor: at }, scrollIntoView: true });
    },
  });
  return true;
}

/** Goes in every editor; it does nothing in one without a partner. */
export const pairing = [
  Prec.highest(EditorView.updateListener.of((update) => {
    const other = update.docChanged && partners.get(update.view);
    if (!other) return;
    const spec = relay(update.transactions, update.startState, update.state, other.state);
    if (spec) other.dispatch(spec);
  })),
  Prec.highest(keymap.of([
    { key: "Mod-z", run: (view) => historyIn(view, undo) },
    { key: "Mod-y", mac: "Mod-Shift-z", run: (view) => historyIn(view, redo) },
    { linux: "Ctrl-Shift-z", run: (view) => historyIn(view, redo) },
  ])),
  Prec.highest(EditorView.domEventHandlers({
    beforeinput(event, view) {
      const command = event.inputType === "historyUndo" ? undo : event.inputType === "historyRedo" ? redo : undefined;
      if (!command || !historyIn(view, command)) return false;
      event.preventDefault();
      return true;
    },
  })),
];

/** Joins two editors that hold the same text. Returns the function that parts them. */
export function pair(owner: EditorView, second: EditorView) {
  partners.set(owner, second);
  partners.set(second, owner);
  owners.set(second, owner);
  return () => {
    partners.delete(owner);
    partners.delete(second);
    owners.delete(second);
  };
}
