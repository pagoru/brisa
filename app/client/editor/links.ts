/** ⌘/Ctrl + click on a local address in code or text opens it in the Web Preview card. */
import { Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { linksIn } from "../preview/servers";

// Ahead of go to definition, which takes the same click.
export const localLinks = (open: (url: string) => void) =>
  Prec.high(EditorView.domEventHandlers({
    mousedown: (event, view) => {
      if (!event.metaKey && !event.ctrlKey) return false;
      const offset = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (offset === null) return false;
      const line = view.state.doc.lineAt(offset);
      const at = offset - line.from;
      const link = linksIn(line.text).find((l) => at >= l.start && at <= l.start + l.text.length);
      if (!link) return false;
      event.preventDefault();
      open(link.url);
      return true;
    },
  }));
