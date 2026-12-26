/** A copied name that its file exports brings its import along when it is pasted in another file. */
import { syntaxTree } from "@codemirror/language";
import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";

type Edit = { from: number; to: number; insert: string };
type Service = {
  path: string;
  /** Whether the selected text is one whole name that the file exports. */
  exported: (view: EditorView, from: number, to: number) => Promise<boolean>;
  importEdit: (view: EditorView, name: string, offset: number, source: string) => Promise<Edit[] | null>;
};

/** The last copied name, shared by all editors. */
let copied: { name: string; path: string; exported: Promise<boolean> } | undefined;

const NAME = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

/** A paste in a string, a comment or an import statement is text. */
const inText = (state: EditorState, at: number) => {
  for (let node = syntaxTree(state).resolveInner(at, 0) as any; node; node = node.parent) {
    if (/String|Comment|ImportDeclaration/.test(node.name)) return true;
  }
  return false;
};

const flash = StateEffect.define<{ from: number; to: number }>({ map: (r, c) => ({ from: c.mapPos(r.from, -1), to: c.mapPos(r.to, 1) }) });
const quiet = StateEffect.define<null>();
const flashed = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(quiet)) set = Decoration.none;
      if (e.is(flash)) set = Decoration.set(Decoration.mark({ class: "cm-new-import" }).range(e.value.from, e.value.to));
    }
    return set;
  },
  provide: (f) => EditorView.decorations.from(f),
});
const theme = EditorView.theme({
  "@keyframes cm-new-import": { from: { backgroundColor: "#3574f066" }, "60%": { backgroundColor: "#3574f066" }, to: { backgroundColor: "transparent" } },
  ".cm-new-import": { borderRadius: "3px", animation: "cm-new-import 2.4s ease-out both" },
});

export const pasteImport = ({ path, exported, importEdit }: Service) => [
  flashed,
  theme,
  EditorView.domEventObservers({
    copy(_, view) {
      const { main, ranges } = view.state.selection;
      const name = view.state.sliceDoc(main.from, main.to);
      copied = ranges.length === 1 && NAME.test(name) ? { name, path, exported: exported(view, main.from, main.to).catch(() => false) } : undefined;
    },
  }),
  EditorView.updateListener.of(({ view, transactions }) => {
    const paste = transactions.find((t) => t.isUserEvent("input.paste"));
    const from = copied;
    if (!paste || !from || from.path === path || view.state.selection.ranges.length > 1) return;
    const end = view.state.selection.main.head;
    const { name } = from;
    if (view.state.sliceDoc(end - name.length, end) !== name || inText(view.state, end - 1)) return;
    // Glued to another name, or a member after a dot: not this symbol.
    if (/[\w$.]/.test(view.state.sliceDoc(Math.max(0, end - name.length - 1), end - name.length)) && !view.state.sliceDoc(0, end - name.length).endsWith("...")) return;
    if (/[\w$]/.test(view.state.sliceDoc(end, end + 1))) return;
    const doc = view.state.doc;
    void from.exported.then(async (yes) => {
      const edits = yes ? await importEdit(view, name, end, from.path) : null;
      if (!edits?.length || view.state.doc !== doc) return;
      view.dispatch({ changes: edits, userEvent: "input.complete" });
      const line = view.state.doc.lineAt(edits[0].from + (edits[0].insert.startsWith("\n") ? 1 : 0));
      view.dispatch({ effects: flash.of({ from: line.from, to: line.to }) });
      setTimeout(() => view.dom.isConnected && view.dispatch({ effects: quiet.of(null) }), 2500);
    });
  }),
];
