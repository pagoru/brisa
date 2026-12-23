/** Which line endings an editor keeps, so that a file nobody edited never differs from the disk. */
import { EditorState, type Extension } from "@codemirror/state";

/**
 * CodeMirror takes `\n`, `\r\n` and a lone `\r` all as the end of a line, and joins lines with `\n`. A file with
 * others needs its own said. In a mix the odd ones stay in the text, as characters.
 */
export function lineEndings(content: string): Extension {
  if (content.includes("\r\n")) return EditorState.lineSeparator.of("\r\n");
  if (content.includes("\r")) return EditorState.lineSeparator.of(content.includes("\n") ? "\n" : "\r");
  return [];
}
