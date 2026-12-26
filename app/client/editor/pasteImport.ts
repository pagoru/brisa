/** A copied name that a file exports brings its import along when it is pasted in another file. */
import { ChangeSet, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import type { Copied, TextEdit } from "../../core/types/pasteTypes.ts";

type Options = {
  root: string;
  path: string;
  enabled: () => boolean;
  /** What the name at `offset` can be imported as, or null when nothing exports it. */
  copiedName: (content: string, offset: number, name: string) => Promise<Copied | null>;
  /** The edits that import it, for the name that ends at `offset`. */
  importEdit: (content: string, offset: number, copied: Copied) => Promise<TextEdit[] | null>;
};

/** The last copy, shared by all editors. Unset when it was not one whole name. */
let last: { name: string; root: string; path: string; found: Promise<Copied | null> } | undefined;

const NAME = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;
const nothing = () => null;

/** How long the new import stays lit. */
const LIT_MS = 2400;
const light = StateEffect.define<{ from: number; to: number } | null>({
  map: (range, changes) => range && { from: changes.mapPos(range.from, 1), to: changes.mapPos(range.to, -1) },
});
const lit = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, transaction) {
    set = set.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(light)) continue;
      const range = effect.value;
      set = range && range.to > range.from ? Decoration.set(Decoration.mark({ class: "cm-new-import" }).range(range.from, range.to)) : Decoration.none;
    }
    return set;
  },
  provide: (field) => EditorView.decorations.from(field),
});
const theme = EditorView.theme({
  "@keyframes cm-new-import": {
    "0%, 60%": { backgroundColor: "color-mix(in srgb, var(--accent) 40%, transparent)" },
    "100%": { backgroundColor: "transparent" },
  },
  ".cm-new-import": { borderRadius: "3px", animation: `cm-new-import ${LIT_MS}ms ease-out both` },
});

export function pasteImport({ root, path, enabled, copiedName, importEdit }: Options) {
  /** Typed since the paste, for an answer that comes later. */
  let since: ChangeSet | undefined;
  let turn = 0;
  let plain = false;

  async function bring(view: EditorView, name: string, end: number, found: Promise<Copied | null>) {
    const mine = ++turn;
    since = ChangeSet.empty(view.state.doc.length);
    const content = view.state.doc.toString();
    const copied = await found;
    const edits = copied && mine === turn ? await importEdit(content, end, copied).catch(nothing) : null;
    if (mine !== turn) return;
    const typed = since!;
    since = undefined;
    if (!edits?.length || !view.dom.isConnected || view.state.readOnly) return;
    // The name was taken out again meanwhile: it needs no import.
    if (view.state.sliceDoc(typed.mapPos(end - name.length, 1), typed.mapPos(end, -1)) !== name) return;
    const changes = ChangeSet.of(edits, typed.length).map(typed);
    view.dispatch({ changes, userEvent: "input.complete" });
    let from = Infinity;
    let to = 0;
    changes.iterChanges((_, __, start, stop) => ((from = Math.min(from, start)), (to = Math.max(to, stop))));
    // The whole statement, also when the name joined one. Without the line breaks around a new one.
    const text = view.state.sliceDoc(from, to);
    from += text.length - text.trimStart().length;
    to -= text.length - text.trimEnd().length;
    if (from >= to) return;
    view.dispatch({ effects: light.of({ from: view.state.doc.lineAt(from).from, to: view.state.doc.lineAt(to).to }) });
    setTimeout(() => mine === turn && view.dom.isConnected && view.dispatch({ effects: light.of(null) }), LIT_MS);
  }

  return [
    lit,
    theme,
    EditorView.domEventObservers({
      copy(_, view) {
        last = undefined;
        const { ranges, main } = view.state.selection;
        const name = view.state.sliceDoc(main.from, main.to);
        if (!enabled() || ranges.length > 1 || !NAME.test(name)) return;
        last = { name, root, path, found: copiedName(view.state.doc.toString(), main.from, name).catch(nothing) };
      },
      cut: () => void (last = undefined),
      keydown(event) {
        // Cmd/Ctrl+Shift+V pastes only the text.
        if (event.key.toLowerCase() === "v" && (event.metaKey || event.ctrlKey)) plain = event.shiftKey;
      },
    }),
    EditorView.updateListener.of(({ view, state, transactions, changes, docChanged }) => {
      if (docChanged && since) since = since.compose(changes);
      if (!transactions.some((t) => t.isUserEvent("input.paste"))) return;
      const skip = plain;
      plain = false;
      const copy = last;
      if (skip || !copy || copy.root !== root || copy.path === path || !enabled() || state.selection.ranges.length > 1) return;
      const end = state.selection.main.head;
      let pasted = "";
      changes.iterChanges((_, __, ___, ____, text) => (pasted += text.toString()));
      if (pasted === copy.name) void bring(view, copy.name, end, copy.found);
    }),
  ];
}
