/** Background check of the project's JSON files, for the Problems card. Open editors report their own. */
import { listFiles, readFile } from "../backend";
import { setFile } from "../problems/store";
import { isJson, jsonProblems } from "./jsonProblems";

/** Bigger files are data dumps, not worth parsing in the background. */
const LIMIT = 1_000_000;

/** Checks the files not open in an editor, and returns every JSON file of the project. */
export async function jsonFiles(root: string, open: Set<string>, stopped: () => boolean, pause: (ms: number) => Promise<unknown>) {
  const all = (await listFiles(root)).filter(isJson).map((p) => (p.startsWith("/") ? p : `${root}/${p}`));
  for (const file of all) {
    if (stopped()) break;
    if (open.has(file)) continue;
    try {
      const text = await readFile(file);
      setFile(root, file, text.length > LIMIT ? [] : jsonProblems(text, file));
    } catch {
      // Unreadable: nothing to show.
    }
    await pause(5);
  }
  return all;
}
