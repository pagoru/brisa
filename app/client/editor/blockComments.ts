/** Enter after `/**` closes the comment; Enter inside one continues it with ` * `, like WebStorm. */
import { EditorSelection, EditorState, type TransactionSpec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { Prec } from "@codemirror/state";

const BLOCK_COMMENT_FILES = /\.(?:[cm]?[jt]sx?|s?css|less|rs|java|kt|kts|c|h|cc|cpp|hpp|cs|go|swift|php|scala|dart|groovy|vue|svelte)$/i;

export function blockCommentEnter(state: EditorState): TransactionSpec | null {
  if (state.selection.ranges.some((r) => !r.empty)) return null;
  let matched = true;
  const change = state.changeByRange((range) => {
    const line = state.doc.lineAt(range.head);
    const before = state.sliceDoc(line.from, range.head);
    const open = /^(\s*)\/\*\*?\s*$/.exec(before);
    const inside = /^(\s*)(\/\*\*?|\*)(?!\/)/.exec(before);
    const head = state.sliceDoc(0, line.from + (inside?.[0].length ?? 0));
    // Must really be inside a comment: the last opener comes after the last closer.
    const unclosed = head.lastIndexOf("/*") > head.lastIndexOf("*/") && !before.includes("*/", inside?.[0].length ?? 0);
    if (!open && !(inside && unclosed)) {
      matched = false;
      return { range };
    }
    const indent = (open ?? inside)![1];
    const star = open || inside![2] !== "*" ? " * " : "* ";
    const prefix = `\n${indent}${star}`;
    const rest = state.sliceDoc(range.head);
    const closer = rest.indexOf("*/");
    const opener = rest.indexOf("/*");
    const closed = closer !== -1 && (opener === -1 || closer < opener);
    const needsClose = open && !closed;
    const insert = needsClose ? `${prefix}\n${indent} */` : prefix;
    return { changes: { from: range.head, insert }, range: EditorSelection.cursor(range.head + prefix.length) };
  });
  return matched ? { ...change, scrollIntoView: true, userEvent: "input" } : null;
}

/** Before basicSetup, so it runs ahead of the default Enter. */
export const blockComments = (path: string) =>
  BLOCK_COMMENT_FILES.test(path)
    ? Prec.high(keymap.of([{
        key: "Enter",
        run: (view: EditorView) => {
          const spec = blockCommentEnter(view.state);
          if (!spec) return false;
          view.dispatch(spec);
          return true;
        },
      }]))
    : [];
