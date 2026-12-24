/** Colors the TODO comments of an editor, from the word on, and tells the TODO card about them. */
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { isOn, onPlugin } from "@brisa/parts/plugins/store";
import { scanTodos } from "./scan";
import { dropOpen, setOpen } from "./store";
import "./todo.css";

/** The colors follow this long after a key, so that a burst of them costs one scan. */
const WAIT_MS = 100;

/** `listed`: whether the card shows this text. The old side of a diff only gets the colors. */
export const todoMarks = (path: string, listed = true) =>
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      timer: ReturnType<typeof setTimeout> | undefined;
      off: () => void;
      constructor(view: EditorView) {
        this.decorations = this.scan(view);
        this.off = onPlugin("todo", () => {
          this.decorations = this.scan(view);
          view.dispatch({});
        });
      }
      scan(view: EditorView) {
        const todos = isOn("todo") ? scanTodos(path, view.state.doc.toString()) : [];
        if (listed) setOpen(this, path, todos);
        return Decoration.set(
          todos.flatMap(({ word, marks }) => marks.filter((m) => m.to > m.from).map((m) => Decoration.mark({ class: `cm-todo ${word}` }).range(m.from, m.to))),
          true,
        );
      }
      update({ docChanged, changes, view }: ViewUpdate) {
        if (!docChanged) return;
        this.decorations = this.decorations.map(changes);
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
          this.decorations = this.scan(view);
          // Nothing changes but the colors, which an update reads again.
          view.dispatch({});
        }, WAIT_MS);
      }
      destroy() {
        this.off();
        clearTimeout(this.timer);
        if (listed) dropOpen(this, path);
      }
    },
    { decorations: (it) => it.decorations },
  );
