import { useEffect, useState } from "react";
import { ask, refreshQueries } from "../store";
import { failure, said } from "@brisa/parts/database/format";
import { fail } from "../krv/use";
import { changed, connectionOf, myMigrate, myVersion, type Env, type MyProject } from "./api";
import { useSure } from "./sure";
export { fail, usePanels, type Panels } from "../krv/use";

/** Where a database is, and how careful Brisa is with it. */
export const ENVS: Record<Env, { name: string; about: string }> = {
  local: { name: "Local", about: "On this computer, for development." },
  staging: { name: "Staging", about: "Shared with others, to try things before they are real." },
  production: { name: "Production", about: "Brisa starts read only, and asks you to type the database's name before anything changes it." },
};

/** Reads again when something changed the database. */
export function useMysql<T>(id: string, get: () => Promise<T>, keys: unknown[] = []) {
  const [state, setState] = useState<{ value?: T; error?: string }>({});
  useEffect(() => {
    let gone = false;
    const read = () => void ask(connectionOf(id), get()).then((value) => !gone && setState({ value }), (e) => !gone && setState({ error: said(failure(e)) }));
    const hear = (e: Event) => (e as CustomEvent).detail === id && read();
    read();
    addEventListener("brisa:mysql", hear);
    return () => {
      gone = true;
      removeEventListener("brisa:mysql", hear);
    };
  }, [id, ...keys]);
  return state;
}

/** Reads the database, its files and its queries again. */
export async function refresh(id: string, queries: string) {
  await refreshQueries(queries).catch(fail);
  changed(id);
}

/** Every so many seconds, reads a database again if another program changed it. */
export function useRefresh(id: string, seconds: number, shows: () => boolean) {
  useEffect(() => {
    if (!seconds) return;
    let timer: ReturnType<typeof setTimeout> | undefined, gone = false, last: string | undefined;
    const look = async (first = false) => {
      // Without a word when it fails: the next look may not, and the button tells why.
      if (first || (!document.hidden && shows())) try {
        const now = await myVersion(id);
        if (!first && !gone && now !== last) changed(id);
        last = now;
      } catch { /* See above. */ }
      if (!gone) timer = setTimeout(() => void look(), seconds * 1000);
    };
    void look(true);
    return () => { gone = true; clearTimeout(timer); };
  }, [id, seconds]);
}

/** Runs what is pending, or only up to a migration. MySQL cannot take back a half of one, so a database that others use is asked about first. */
export function useMigrate(id: string, project: MyProject) {
  const sure = useSure();
  return async (upTo?: string) => {
    const pending = project.migrations.filter((m) => m.at === null && (!upTo || m.name <= upTo)), what = pending.length === 1 ? pending[0].name : `${pending.length} migrations`;
    if (!await sure({ text: `Run ${what} on ${project.database}? MySQL cannot take back a half of one.`, ok: "Run", always: project.options.env !== "local" && !project.copy })) return;
    const done = await myMigrate(id, upTo).catch(fail);
    changed(id);
    return done ? { ...done, count: pending.length } : undefined;
  };
}
