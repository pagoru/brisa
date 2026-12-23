import { useEffect, useState } from "react";
import { message } from "../../dialog";
import { failure, said } from "../format";
import { ask } from "../store";

export const fail = (e: unknown) => void message(said(failure(e)), { title: "Database", kind: "error" });

/** Reads again when something changed the database. */
export const useKrv = <T,>(id: string, get: () => Promise<T>, keys: unknown[] = []) => useRead("brisa:krv", id, get, keys);
export function useRead<T>(event: string, id: string, get: () => Promise<T>, keys: unknown[] = []) {
  const [state, setState] = useState<{ value?: T; error?: string }>({});
  useEffect(() => {
    let gone = false;
    const read = () => void ask(id, get()).then((value) => !gone && setState({ value }), (e) => !gone && setState({ error: said(failure(e)) }));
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

/** Which panels of the Database card are open: the list at the left, and the rows or the code at the bottom. On this computer, for every project. */
export type Panels = { left: boolean; bottom: boolean };
const PANELS = "brisa:database-panels";
export function usePanels() {
  const [panels, setPanels] = useState<Panels>(() => ({ left: true, bottom: true, ...JSON.parse(localStorage.getItem(PANELS) ?? "{}") }));
  const set = (part: Partial<Panels>) => setPanels((now) => {
    const next = { ...now, ...part };
    localStorage.setItem(PANELS, JSON.stringify(next));
    return next;
  });
  return [panels, set] as const;
}
