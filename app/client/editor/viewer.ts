/** Text that is only read: highlighted and searchable, with no file behind it. */
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { findInFile } from "./find";
import { jsColors } from "./jsColors";
import { baseActions } from "./keymap";
import { actionKeymap } from "./actions";
import { activeBindings } from "../keymap";
import { MAC } from "../keys";
import { languageFor } from "./language";
import { darcula } from "./theme";
import { isTypeScript } from "./typescript";
import { sqlStrings } from "./sql";
import { yamlColors } from "./yamlColors";
import { zoomGestures } from "./zoom";
import { setting } from "../settings/store";

/** Returns what removes it again. With `onChange` the text can be edited. */
export function createViewer(parent: HTMLElement, name: string, text: string, onChange?: (text: string) => void) {
  const language = new Compartment();
  const state = EditorState.create({
    doc: text,
    extensions: [
      baseActions,
      actionKeymap(activeBindings(), MAC),
      basicSetup,
      findInFile,
      darcula(name),
      language.of([]),
      isTypeScript(name) ? jsColors : [],
      /\.ya?ml$/i.test(name) ? yamlColors : [],
      setting("editor.sqlInStrings") ? sqlStrings(name) : [],
      zoomGestures,
      EditorState.readOnly.of(!onChange),
      onChange
        ? EditorView.updateListener.of((update) => update.docChanged && onChange(update.state.doc.toString()))
        : [],
      setting("editor.wordWrap") ? EditorView.lineWrapping : [],
      EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
    ],
  });
  const view = new EditorView({ parent, state });
  languageFor(name)?.then((support) => view.dispatch({ effects: language.reconfigure(support) }));
  return () => view.destroy();
}
