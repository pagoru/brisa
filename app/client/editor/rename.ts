/** Writes a rename into every file it touches: all of them, or none. */
import type { Edit } from "../../core/types/usages.ts";
import { readFile, writeFile } from "../backend";
import { buffers } from "./buffers";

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

export async function rename(root: string, edits: Edit[], from: string, to: string) {
  const files = await Promise.all(
    [...new Set(edits.map((e) => e.path))].map(async (path) => {
      const open = buffers.get(path);
      const before = open ? open.text() : await readFile(path);
      const after = applyEdits(before, edits.filter((e) => e.path === path), from, to);
      return { path, open, before, after };
    }),
  );
  // Closed files first: if one cannot be written, the others go back and no editor has changed.
  const written: typeof files = [];
  try {
    for (const file of files.filter((f) => !f.open)) {
      await writeFile(file.path, file.after);
      written.push(file);
    }
  } catch (e) {
    await Promise.all(written.map((f) => writeFile(f.path, f.before)));
    throw e;
  }
  for (const file of files) await file.open?.apply(file.after);
  window.dispatchEvent(new CustomEvent("brisa:fs", { detail: root }));
}
