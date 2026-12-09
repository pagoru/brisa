/** Pasted multi-line text takes the indentation of the line it lands on. Cmd/Ctrl+Shift+V pastes as is. */
import { indentUnit } from "@codemirror/language";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { reindent } from "./indent";

export function reindentPaste(enabled: () => boolean) {
  let plain = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return EditorView.domEventHandlers({
    keydown(event) {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "v") {
        plain = true;
        clearTimeout(timer);
        timer = setTimeout(() => (plain = false), 1000);
      }
      return false;
    },
    paste(event, view) {
      const skip = plain;
      plain = false;
      const text = event.clipboardData?.getData("text/plain");
      if (skip || !text || !enabled() || !/\r?\n/.test(text)) return false;
      const { state } = view;
      if (state.selection.ranges.length > 1 || state.readOnly) return false;
      const tab = state.tabSize;
      const unit = state.facet(indentUnit);
      event.preventDefault();
      const changes = state.changeByRange((range) => {
        const line = state.doc.lineAt(range.from);
        const indent = /^[ \t]*/.exec(line.text)![0];
        let from = range.from;
        let to = range.to;
        // Caret inside the leading margin: replace the whole margin so it is not doubled.
        if (/^[ \t]*$/.test(state.sliceDoc(line.from, from))) {
          from = line.from;
          to = Math.max(to, line.from + indent.length);
        }
        const before = state.sliceDoc(line.from, from);
        const tail = state.doc.lineAt(to).text.slice(to - state.doc.lineAt(to).from);
        const insert = reindent(text, before, indent, unit, tab, tail).replace(/\n/g, state.lineBreak);
        return { changes: { from, to, insert }, range: EditorSelection.cursor(from + insert.length) };
      });
      view.dispatch(state.update(changes, { scrollIntoView: true, userEvent: "input.paste" }));
      return true;
    },
  });
}
