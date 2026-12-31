/** Writes a rename into every file it touches. */
import type { Edit } from "../../core/types/usages.ts";
import { writeAll } from "./writeAll";

/** Names an identifier may not take. */
const RESERVED = new Set(
  ("break case catch class const continue debugger default delete do else enum export extends false finally for " +
    "function if import in instanceof new null return super switch this throw true try typeof var void while with " +
    "await implements interface let package private protected public static yield").split(" "),
);

export const isName = (name: string) =>
  /^#?[$_\p{ID_Start}][$‌‍\p{ID_Continue}]*$/u.test(name) && !RESERVED.has(name);

/** The content of one file after its edits. Keeps its line endings. */
export function applyEdits(content: string, edits: Edit[], from: string, to: string) {
  const starts = [0];
  for (const end of content.matchAll(/\r\n|\r|\n/g)) starts.push(end.index + end[0].length);
  return [...edits]
    // Last first, so the earlier places stay put.
    .sort((a, b) => b.line - a.line || b.column - a.column)
    .reduce((text, edit) => {
      const start = starts[edit.line - 1] + edit.column;
      if (text.slice(start, start + edit.length) !== from) {
        throw new Error(`${edit.path} changed meanwhile. Nothing was renamed.`);
      }
      return text.slice(0, start) + edit.prefix + to + edit.suffix + text.slice(start + edit.length);
    }, content);
}

export const rename = (root: string, edits: Edit[], from: string, to: string) =>
  writeAll(root, edits.map((e) => e.path), (path, text) => applyEdits(text, edits.filter((e) => e.path === path), from, to));
