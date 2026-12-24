import { useEffect, useState } from "react";
import { ask as confirm, message } from "@brisa/parts/dialog";
import { failure, said } from "@brisa/parts/database/format";
import { ask, refreshQueries } from "../store";
import { changed, krvEmpty, krvMigrate, krvRefresh, krvSet, krvVersion, callsIn, rootOf, type KrvProject } from "./api";

export const fail = (e: unknown) => void message(said(failure(e)), { title: "Database", kind: "error" });

/** Deletes everything in a database, when the user is sure. */
export async function clear(id: string, name: string, copy = false) {
  const sure = await confirm(`Delete everything in ${name}? Every row goes, and its migrations can run again from the first one. The project's files stay. ${copy ? "It is a copy: the database it was made from is not touched." : "It is backed up first, so Backups can bring it back."}`, { title: "Clear Database", kind: "warning", okLabel: "Clear" });
  if (sure) await krvEmpty(id).then(() => changed(id), fail);
}

/** Reads the database, its files and its calls again. */
export async function refresh(id: string) {
  await krvRefresh(id).catch(fail);
  await refreshQueries(callsIn(rootOf(id))).catch(fail);
  changed(id);
}

/** Every so many seconds, reads a database again if another program changed it. A remote one cannot tell, so it is always read. */
export function useRefresh(id: string, seconds: number, remote: boolean, shows: () => boolean, version = krvVersion, refresh = krvRefresh) {
  useEffect(() => {
    if (!seconds) return;
    let timer: ReturnType<typeof setTimeout> | undefined, gone = false, last: string | null | undefined;
    const look = async (first = false) => {
      // Without a word when it fails: the next look may not, and the button tells why.
      if (first || (!document.hidden && shows())) try {
        const now = remote ? null : await version(id);
        if (!first && !gone && (remote || (now !== null && now !== last))) await refresh(id), changed(id);
        last = now;
      } catch { /* See above. */ }
      if (!gone) timer = setTimeout(() => void look(), seconds * 1000);
    };
    void look(true);
    return () => { gone = true; clearTimeout(timer); };
  }, [id, seconds, remote]);
}

/** Runs what is pending, or only up to a migration. A remote database has no copy to go back to, so it is asked first. */
export async function migrate(id: string, project: KrvProject, upTo?: string) {
  const pending = project.migrations.filter((m) => m.at === null && (!upTo || m.name <= upTo));
  if (project.remote && !await confirm(`${project.database} is not copied first, so a migration that fails halfway stays that way. Run ${pending.length === 1 ? pending[0].name : pending.length ? `${pending.length} migrations` : "it"}?`, { title: "Migrations", kind: "warning", okLabel: "Run" })) return;
  const done = await krvMigrate(id, upTo).catch(fail);
  changed(id);
  return done ? { ...done, count: pending.length } : undefined;
}
/** Another list of migrations, for one database. */
export const setEnvironment = (id: string, environment: string) => void krvSet(id, { environment }).then(() => changed(id), fail);

/** Reads again when something changed the database. */
export const useKrv = <T,>(id: string, get: () => Promise<T>, keys: unknown[] = []) => useRead("brisa:krv", id, get, keys);
export function useRead<T>(event: string, id: string, get: () => Promise<T>, keys: unknown[] = []) {
  const [state, setState] = useState<{ value?: T; error?: string; /** It needs its key first. */ locked?: boolean }>({});
  useEffect(() => {
    let gone = false;
    const read = () => void ask(id, get()).then((value) => !gone && setState({ value }), (e) => !gone && setState({ error: said(failure(e)), locked: (e as { kind?: string })?.kind === "secrets" }));
    const hear = (e: Event) => (e as CustomEvent).detail === id && read();
    read();
    addEventListener(event, hear);
    return () => {
      gone = true;
      removeEventListener(event, hear);
    };
  }, [id, ...keys]);
  return state;
}

/** Which panels of the Database card are open: the list at the left, and the rows or the code at the bottom. And whether a database opens as its diagram or its data. On this computer, for every project. */
export type Panels = { left: boolean; bottom: boolean; view: "tables" | "data" };
const PANELS = "brisa:database-panels";
export function usePanels() {
  const [panels, setPanels] = useState<Panels>(() => ({ left: true, bottom: true, view: "tables", ...JSON.parse(localStorage.getItem(PANELS) ?? "{}") }));
  const set = (part: Partial<Panels>) => setPanels((now) => {
    const next = { ...now, ...part };
    localStorage.setItem(PANELS, JSON.stringify(next));
    return next;
  });
  return [panels, set] as const;
}
