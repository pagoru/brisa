/** Writes new text into many files: all of them, or none. Open editors take it as an edit that can be undone. */
import { readFile, writeFile } from "../backend";
import { buffers } from "./buffers";

type Disk = { read: typeof readFile; write: typeof writeFile };

/** `change` gives the new text of a file from the one it has now. */
export async function writeAll(root: string, paths: string[], change: (path: string, text: string) => string, disk: Disk = { read: readFile, write: writeFile }) {
  const files = await Promise.all(
    [...new Set(paths)].map(async (path) => {
      const open = buffers.get(path);
      const before = open ? open.text() : await disk.read(path);
      return { path, open, before, after: change(path, before) };
    }),
  );
  /** What puts back each file that was changed, in order. */
  const back: { path: string; run: () => Promise<void> }[] = [];
  try {
    // Closed files first: if one cannot be written, no editor has changed.
    for (const { path, open, before, after } of files) {
      if (open) continue;
      await disk.write(path, after, before);
      back.push({ path, run: () => disk.write(path, before, after) });
    }
    for (const { path, open, before, after } of files) {
      if (!open) continue;
      if (open.text() !== before) throw new Error(`${path} changed meanwhile.`);
      back.push({
        path,
        run: async () => {
          // What was typed since is not lost.
          if (open.text() !== after) throw new Error(`${path} changed meanwhile.`);
          await open.apply(before, true);
        },
      });
      // Not formatted: the places of what is still to be changed would move, and going back would change more.
      await open.apply(after, true);
    }
  } catch (e) {
    const stuck: string[] = [];
    for (const { path, run } of back.reverse()) await run().catch(() => stuck.push(path));
    window.dispatchEvent(new CustomEvent("brisa:fs", { detail: root }));
    if (!stuck.length) throw e;
    throw new Error(`${e instanceof Error ? e.message : e} These could not be put back as they were: ${stuck.join(", ")}`);
  }
  window.dispatchEvent(new CustomEvent("brisa:fs", { detail: root }));
}
