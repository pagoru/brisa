import { LanguageDescription, indentUnit } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { Compartment, EditorState, Transaction } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { basicSetup } from "codemirror";
import { backticks } from "./backticks";
import { webstormKeymap } from "./keymap";
import { isTypeScript, typeScript, type Location } from "./typescript";
import { darcula } from "./theme";
import { zoomGestures } from "./zoom";

type Options = {
  root: string;
  path: string;
  content: string;
  cursor?: number;
  onSave: () => void;
  onChange: () => void;
  onBlur: () => void;
  onCursor: (line: number, column: number, offset: number) => void;
  onNavigate: (location: Location) => void;
  onEnvironment: (env: string) => void;
};

export function createEditor(parent: HTMLElement, options: Options) {
  const language = new Compartment();
  // Keep the file's own line endings and indentation.
  const crlf = options.content.includes("\r\n");
  const indent = /^(\t| {2,8})\S/m.exec(options.content)?.[1] ?? "  ";

  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: options.content,
      selection: { anchor: Math.min(options.cursor ?? 0, options.content.replace(/\r\n/g, "\n").length) },
      extensions: [
        keymap.of([{ key: "Mod-s", run: () => (options.onSave(), true) }, ...webstormKeymap, indentWithTab]),
        // Before basicSetup, so it sees `{` ahead of the bracket closer.
        isTypeScript(options.path) ? backticks : [],
        basicSetup,
        darcula,
        zoomGestures,
        isTypeScript(options.path) ? typeScript(options) : [],
        language.of([]),
        indentUnit.of(indent),
        crlf ? EditorState.lineSeparator.of("\r\n") : [],
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !update.transactions.some((t) => t.annotation(Transaction.remote))) {
            options.onChange();
          }
          if (update.focusChanged && !update.view.hasFocus) options.onBlur();
          if (update.selectionSet || update.docChanged || (update.focusChanged && update.view.hasFocus)) {
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            options.onCursor(line.number, head - line.from + 1, head);
          }
        }),
      ],
    }),
  });
  view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: "center" }) });

  // Grammars load on demand, so they cost nothing at startup.
  const name = options.path.split("/").pop()!;
  const found =
    LanguageDescription.matchFilename(languages, name.replace(/\.jsonc$/, ".json").replace(/\.svg$/, ".xml"));
  found?.load().then((support) => view.dispatch({ effects: language.reconfigure(support) }));

  return {
    text: () => view.state.sliceDoc(),
    focus: () => view.focus(),
    /** Move the caret to a 1-based line and 0-based column. */
    goTo: (line: number, column: number) => {
      const at = view.state.doc.line(Math.min(line, view.state.doc.lines));
      const anchor = Math.min(at.from + column, at.to);
      view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: "center" }) });
      view.focus();
    },
    /** Content changed on disk: swap it in without marking the file as edited. */
    replace: (content: string) => {
      const doc = view.state.toText(content);
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: doc },
        selection: { anchor: Math.min(view.state.selection.main.head, doc.length) },
        annotations: Transaction.remote.of(true),
      });
    },
    destroy: () => view.destroy(),
  };
}
