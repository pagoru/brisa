import { useEffect, useState } from "react";
import { message } from "../../dialog";
import { failure, said } from "../format";
import { ask } from "../store";

export const fail = (e: unknown) => void message(said(failure(e)), { title: "Database", kind: "error" });

/** Reads again when something changed the database. */
export function useKrv<T>(id: string, get: () => Promise<T>, keys: unknown[] = []) {
  const [state, setState] = useState<{ value?: T; error?: string }>({});
  useEffect(() => {
    let gone = false;
    const read = () => void ask(id, get()).then((value) => !gone && setState({ value }), (e) => !gone && setState({ error: said(failure(e)) }));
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
