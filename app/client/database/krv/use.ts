import { useEffect, useState } from "react";
import { ask as confirm, message } from "../../dialog";
import { failure, said } from "../format";
import { ask } from "../store";
import { changed, krvEmpty } from "./api";

export const fail = (e: unknown) => void message(said(failure(e)), { title: "Database", kind: "error" });

/** Deletes every row of a database, when the user is sure. */
export async function clear(id: string, name: string, copy = false) {
  const sure = await confirm(`Delete every row of ${name}? Its tables and migrations stay. ${copy ? "It is a copy: the database it was made from is not touched." : "It is backed up first, so Backups can bring the rows back."}`, { title: "Clear Database", kind: "warning", okLabel: "Clear" });
  if (sure) await krvEmpty(id).then(() => changed(id), fail);
}

/** Reads again when something changed the database. */
export function useKrv<T>(id: string, get: () => Promise<T>, keys: unknown[] = []) {
  const [state, setState] = useState<{ value?: T; error?: string; /** It needs its key first. */ locked?: boolean }>({});
  useEffect(() => {
    let gone = false;
    const read = () => void ask(id, get()).then((value) => !gone && setState({ value }), (e) => !gone && setState({ error: said(failure(e)), locked: (e as { kind?: string })?.kind === "secrets" }));
    const hear = (e: Event) => (e as CustomEvent).detail === id && read();
    read();
    addEventListener("brisa:krv", hear);
    return () => {
      gone = true;
      removeEventListener("brisa:krv", hear);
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
