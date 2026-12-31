/** Writes new text into many files: all of them, or none. Open editors take it as an edit that can be undone. */
import { readFile, writeFile } from "../backend";
import { buffers } from "./buffers";

/** `change` gives the new text of a file from the one it has now. */
export async function writeAll(root: string, paths: string[], change: (path: string, text: string) => string) {
  const files = await Promise.all(
    [...new Set(paths)].map(async (path) => {
      const open = buffers.get(path);
      const before = open ? open.text() : await readFile(path);
      return { path, open, before, after: change(path, before) };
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
