/** One line of SQL, colored and completed as in the editor. */
import { autocompletion, closeBrackets, closeCompletion, completionStatus, selectedCompletion } from "@codemirror/autocomplete";
import { Compartment, EditorState, type Extension, Prec } from "@codemirror/state";
import { EditorView, keymap, placeholder, tooltips } from "@codemirror/view";
import { minimalSetup } from "codemirror";
import { useEffect, useRef } from "react";
import { darcula } from "@brisa/parts/editor/theme";
import { setting } from "@brisa/parts/settings/store";

type Props = { label: string; hint: string; value: string; language: Extension; onChange: (text: string) => void; onEnter: () => void; file?: string };

export function SqlField({ label, hint, value, language, onChange, onEnter, file = "part.sql" }: Props) {
  const place = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const slot = useRef(new Compartment()).current;
  const now = useRef({ onChange, onEnter });
  now.current = { onChange, onEnter };

  /** Takes what the list offers, unless it is already typed. */
  const enter = (editor: EditorView) => {
    const offered = completionStatus(editor.state) === "active" && selectedCompletion(editor.state)?.label;
    if (offered && !editor.state.sliceDoc(0, editor.state.selection.main.head).toLowerCase().endsWith(offered.toLowerCase())) return false;
    closeCompletion(editor);
    now.current.onEnter();
    return true;
  };

  useEffect(() => {
    const editor = new EditorView({
      parent: place.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          minimalSetup,
          closeBrackets(),
          // Before the list, which has an Enter of its own.
          Prec.highest(keymap.of([{ key: "Enter", run: enter }])),
          autocompletion(),
          // The field is too low for the list, and its card may be too.
          tooltips({ parent: document.body, position: "fixed" }),
          EditorView.clipboardInputFilter.of((text) => text.trim().replace(/\s*[\r\n]+\s*/g, " ")),
          EditorState.transactionFilter.of((tr) => (tr.newDoc.lines > 1 ? [] : tr)),
          EditorView.contentAttributes.of({ "aria-label": label }),
          placeholder(hint),
          darcula(file),
          slot.of(language),
          EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
          EditorView.updateListener.of((update) => update.docChanged && now.current.onChange(update.state.doc.toString())),
        ],
      }),
    });
    view.current = editor;
    return () => {
      view.current = undefined;
      editor.destroy();
    };
  }, []);
  useEffect(() => view.current?.dispatch({ effects: slot.reconfigure(language) }), [language]);
  useEffect(() => {
    const editor = view.current;
    const text = editor?.state.doc.toString();
    if (editor && text !== value) editor.dispatch({ changes: { from: 0, to: text!.length, insert: value } });
  }, [value]);

  return <div ref={place} className="db-sql" />;
}
