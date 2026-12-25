/** The Git status a project had when it was last shown, so its tree does not wait for Git at the next start. */
import type { GitStatus } from "@brisa/parts/backend";

const keyOf = (root: string) => `brisa.status:${root}`;
/** With more, Git's answer is waited for: all projects share the room of the storage. */
const LIMIT = 1000;

export function lastStatus(root: string, storage: Pick<Storage, "getItem"> = localStorage): GitStatus | undefined {
  try {
    const kept = JSON.parse(storage.getItem(keyOf(root)) ?? "null");
    return kept && typeof kept === "object" ? kept : undefined;
  } catch {
    return undefined;
  }
}

export function keepStatus(root: string, status: GitStatus, storage: Pick<Storage, "setItem" | "removeItem"> = localStorage) {
  try {
    if (Object.keys(status).length > LIMIT) storage.removeItem(keyOf(root));
    else storage.setItem(keyOf(root), JSON.stringify(status));
  } catch {
    // Full. The next start waits for Git.
    storage.removeItem(keyOf(root));
  }
}
