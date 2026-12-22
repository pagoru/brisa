/** What an open file was in git HEAD, for the change markers in the editor. */
import { readFile } from "../backend";
import * as git from "./api";
import { originalText } from "./original";

type Ask = { overview: typeof git.overview; workingDiff: typeof git.workingDiff; readFile: typeof readFile };

/** The answer git gave for one file change, shared by every open editor that hears of it. */
const answers = new WeakMap<Event, Map<string, ReturnType<typeof git.overview>>>();

function overviewFor(root: string, event: Event | undefined, ask: Ask) {
  if (!event) return ask.overview(root);
  let byRoot = answers.get(event);
  if (!byRoot) answers.set(event, (byRoot = new Map()));
  let answer = byRoot.get(root);
  if (!answer) byRoot.set(root, (answer = ask.overview(root)));
  return answer;
}

/**
 * HEAD's text is the file on disk with the diff taken back out, so no command of its own is needed.
 * `null` when there is nothing to compare with. `event` is the file change that made the editor ask.
 */
export async function headText(root: string, path: string, event?: Event, ask: Ask = { overview: git.overview, workingDiff: git.workingDiff, readFile }) {
  const found = await overviewFor(root, event, ask);
  const prefix = found ? found.top.replace(/\/$/, "") + "/" : "";
  if (!found || !path.startsWith(prefix)) return null;
  const file = path.slice(prefix.length);
  // Only a changed file has a diff to ask for.
  if (!found.changes.some((change) => change.path === file)) return ask.readFile(path);
  const [disk, diff] = await Promise.all([ask.readFile(path), ask.workingDiff(root, file)]);
  return diff.binary || diff.truncated ? null : originalText(disk, diff.hunks);
}
