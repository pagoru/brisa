/** Loading repository data, and running the operations that change it. */
import { message } from "../dialog";
import { useEffect, useRef, useState } from "react";
import type { Outcome } from "./api";
import { settleEditors } from "../temp";

/**
 * Reads again on file changes (git's own folder included), when the window comes back and after
 * every operation. Nothing is read while `active` is false.
 */
export function useGitData<T>(root: string, active: boolean, load: () => Promise<T>, keys: unknown[] = []) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const last = useRef("");
  useEffect(() => {
    if (!active) return;
    let stale = false;
    let sequence = 0;
    const reload = () => {
      const turn = ++sequence;
      load().then(
        (found) => {
          if (stale || turn !== sequence) return;
          setError("");
          // Most file changes leave git as it was: skip the redraw.
          const text = JSON.stringify(found);
          if (text !== last.current) setData(found);
          last.current = text;
        },
        (e) => !stale && turn === sequence && setError(String(e)),
      );
    };
    const onFiles = (e: Event) => (e as CustomEvent).detail === root && reload();
    reload();
    window.addEventListener("brisa:fs", onFiles);
    window.addEventListener("focus", reload);
    return () => {
      stale = true;
      window.removeEventListener("brisa:fs", onFiles);
      window.removeEventListener("focus", reload);
    };
  }, [root, active, ...keys]);
  return { data, error };
}

/**
 * Tells every view of the project that files or the repository changed. `gitOnly`: no file of the work tree did (a fetch),
 * so the type service has nothing to check again. `asked`: someone waits for it, so it does that at once.
 */
export const changed = (root: string, gitOnly = false, asked = false) =>
  window.dispatchEvent(Object.assign(new CustomEvent("brisa:fs", { detail: root }), { gitOnly, asked }));

/** Whether a `brisa:fs` event came from Reload from Disk. */
export const isAsked = (event: Event) => !!(event as Event & { asked?: boolean }).asked;

/** Whether a `brisa:fs` event came from git alone. */
export const isGitOnly = (event: Event) => !!(event as Event & { gitOnly?: boolean }).gitOnly;

/** Runs an operation, showing git's own message when it refuses. True when it worked. */
export async function attempt(root: string, title: string, operation: () => Promise<unknown>) {
  try {
    await settleEditors(root);
    await operation();
    return true;
  } catch (e) {
    await message(String(e), { title, kind: "error" });
    return false;
  } finally {
    changed(root);
  }
}

/** Like `attempt`, for what may stop on conflicts. The card then shows Continue and Abort. */
export async function operate(root: string, title: string, operation: () => Promise<Outcome>) {
  let outcome: Outcome | undefined;
  const ran = await attempt(root, title, async () => (outcome = await operation()));
  if (outcome?.stopped) {
    await message(`${outcome.note ?? ""}\n\nSort it out in Changes, then press Continue or Abort.`.trim(), {
      title: `${title}: git stopped`,
      kind: "warning",
    });
  } else if (outcome?.note) {
    await message(outcome.note, { title: "Your uncommitted changes need attention", kind: "warning" });
  }
  return ran && !outcome?.stopped;
}
