/**
 * The right pane of a split view: the same file, editable. It has no save of its own,
 * no buffers and no language services: every edit goes to the editor that owns the file,
 * and that editor pushes the text back here after every change, from disk included.
 */
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { languageFor } from "./language";
import { darcula } from "./theme";
import { jsColors } from "./jsColors";
import { yamlColors } from "./yamlColors";
import { sqlStrings } from "./sql";
import { isTypeScript } from "./typescript";
import { onSettings, setting } from "../settings/store";

type Options = {
  path: string;
  content: string;
  /** An edit typed here, with the whole text: the owner applies it as the user's own edit. */
  onEdit: (text: string) => void;
};

export function createMirror(parent: HTMLElement, options: Options) {
  const { path } = options;
  // Text pushed by the owner does not go back to it, or the two would echo each other.
  let applying = false;
  const settings = new Compartment();
  const preferred = () => [
    EditorState.tabSize.of(setting("editor.tabSize")),
    setting("editor.wordWrap") ? EditorView.lineWrapping : [],
    setting("editor.sqlInStrings") ? sqlStrings(path) : [],
    EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
  ];
  const language = new Compartment();
  const crlf = options.content.includes("\r\n");
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: options.content,
      extensions: [
        lineNumbers(),
        darcula(path),
        isTypeScript(path) ? jsColors : [],
        /\.ya?ml$/i.test(path) ? yamlColors : [],
        basicSetup,
        settings.of(preferred()),
        language.of([]),
        crlf ? EditorState.lineSeparator.of("\r\n") : [],
        EditorView.updateListener.of((update) => {
          if (!applying && update.docChanged) options.onEdit(view.state.doc.toString());
        }),
      ],
    }),
  });
  const unfollow = onSettings(() => view.dispatch({ effects: settings.reconfigure(preferred()) }));
  languageFor(path.split("/").pop()!)?.then((support) => view.dispatch({ effects: language.reconfigure(support) }));
  return {
    /** Takes the text of the editor it mirrors, as a minimal change so the scroll stays. */
    sync: (text: string) => {
      if (text === view.state.doc.toString()) return;
      const before = view.state.doc.toString();
      const shortest = Math.min(before.length, text.length);
      let from = 0;
      while (from < shortest && before[from] === text[from]) from++;
      let end = 0;
      while (end < shortest - from && before[before.length - 1 - end] === text[text.length - 1 - end]) end++;
      applying = true;
      try {
        view.dispatch({ changes: { from, to: before.length - end, insert: text.slice(from, text.length - end) } });
      } finally {
        applying = false;
      }
    },
    destroy: () => {
      unfollow();
      // Closing must never throw: an error here unmounts the whole UI.
      try {
        view.destroy();
      } catch (e) {
        console.error(e);
      }
    },
  };
}