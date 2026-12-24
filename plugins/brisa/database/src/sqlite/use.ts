import { useEffect } from "react";
import { ask as confirm } from "@brisa/parts/dialog";
import { fail, useRead } from "../krv/use";
import { refreshQueries } from "../store";
import { changed, liteClear, liteMigrate, liteVersion, queriesIn, rootOf, type LiteProject } from "./api";
export { fail, usePanels, type Panels } from "../krv/use";

export const useLite = <T,>(id: string, get: () => Promise<T>, keys: unknown[] = []) => useRead("brisa:sqlite", id, get, keys);

/** Deletes everything in a database, when the user is sure. */
export async function clear(id: string, name: string, copy = false) {
  const sure = await confirm(`Delete everything in ${name}? Every table and row goes, and its migrations can run again from the first one. The project's files stay. ${copy ? "It is a copy: the database it was made from is not touched." : "It is backed up first, so Backups can bring it back."}`, { title: "Clear Database", kind: "warning", okLabel: "Clear" });
  if (sure) await liteClear(id).then(() => changed(id), fail);
}

/** Reads the database, its files and its queries again. */
export async function refresh(id: string) {
  await refreshQueries(queriesIn(rootOf(id))).catch(fail);
  changed(id);
}

/** Every so many seconds, reads a database again if another program changed it. */
export function useRefresh(id: string, seconds: number, shows: () => boolean) {
  useEffect(() => {
    if (!seconds) return;
    let timer: ReturnType<typeof setTimeout> | undefined, gone = false, last: string | null | undefined;
    const look = async (first = false) => {
      // Without a word when it fails: the next look may not, and the button tells why.
      if (first || (!document.hidden && shows())) try {
        const now = await liteVersion(id);
        if (!first && !gone && now !== last) changed(id);
        last = now;
      } catch { /* See above. */ }
      if (!gone) timer = setTimeout(() => void look(), seconds * 1000);
    };
    void look(true);
    return () => { gone = true; clearTimeout(timer); };
  }, [id, seconds]);
}

/** Runs what is pending, or only up to a migration. */
export async function migrate(id: string, project: LiteProject, upTo?: string) {
  const count = project.migrations.filter((m) => m.at === null && (!upTo || m.name <= upTo)).length;
  const done = await liteMigrate(id, upTo).catch(fail);
  changed(id);
  return done ? { ...done, count } : undefined;
}
