/** In a `.http` file: a run button beside each request, ⌘⏎, and a right-click menu. */
import { Prec, StateField, type EditorState } from "@codemirror/state";
import { EditorView, gutter, GutterMarker, keymap } from "@codemirror/view";
import { parseHttp, requestAt } from "./parse";
import { K } from "../keys";

export type RequestActions = {
  /** `line` is any line of the request, from 1. */
  run: (line: number) => void;
  menu: (x: number, y: number, line: number) => void;
};

const parse = (state: EditorState) => parseHttp(state.sliceDoc());

const requests = StateField.define({
  create: parse,
  update: (value, transaction) => (transaction.docChanged ? parse(transaction.state) : value),
});

class Run extends GutterMarker {
  toDOM() {
    const button = document.createElement("div");
    button.className = "cm-http-run";
    button.title = K("Run Request (⌘⏎)");
    button.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9l7-4.5z"/></svg>`;
    return button;
  }
}

const marker = new Run();

export function httpEditor(actions: RequestActions) {
  const lineAt = (view: EditorView, position: number) => view.state.doc.lineAt(position).number;
  return [
    requests,
    gutter({
      class: "cm-http-gutter",
      lineMarker: (view, line) => {
        const number = lineAt(view, line.from);
        return view.state.field(requests).requests.some((r) => r.line === number) ? marker : null;
      },
      lineMarkerChange: (update) => update.docChanged,
      initialSpacer: () => marker,
      domEventHandlers: {
        mousedown: (view, line, event) => {
          const number = lineAt(view, line.from);
          if ((event as MouseEvent).button !== 0) return false;
          if (!view.state.field(requests).requests.some((r) => r.line === number)) return false;
          event.preventDefault();
          actions.run(number);
          return true;
        },
      },
    }),
    Prec.high(
      keymap.of([{ key: "Mod-Enter", run: (view) => (actions.run(lineAt(view, view.state.selection.main.head)), true) }]),
    ),
    EditorView.domEventHandlers({
      contextmenu: (event, view) => {
        // Over a selection the system's menu stays, to cut and copy.
        if (!view.state.selection.main.empty) return false;
        const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
        if (position === null) return false;
        const line = lineAt(view, position);
        if (!requestAt(view.state.field(requests), line)) return false;
        event.preventDefault();
        view.dispatch({ selection: { anchor: position } });
        actions.menu(event.clientX, event.clientY, line);
        return true;
      },
    }),
  ];
}
