import { useEffect, useRef, useState, type CSSProperties } from "react";
import { message } from "@brisa/parts/dialog";
import { failure, said } from "@brisa/parts/database/format";
import { useSplit } from "@brisa/parts/git/Splitter";
import type { Connection } from "./api";

export const fail = (e: unknown) => void message(said(failure(e)), { title: "S3 Buckets", kind: "error" });
/** Something changed in a connection: what shows it reads again. */
export const changed = (id: string) => void dispatchEvent(new CustomEvent("brisa:s3", { detail: id }));

/** Asks, and asks again when something changed there. What it had shows meanwhile. */
export function useS3<T>(id: string, get: () => Promise<T>, keys: unknown[] = []) {
  const [state, setState] = useState<{ value?: T; error?: string; /** What the panel can do about it. */ kind?: string; key?: string }>({});
  const key = JSON.stringify([id, ...keys]), turn = useRef(0);
  useEffect(() => {
    const read = () => {
      const mine = ++turn.current;
      get().then((value) => mine === turn.current && setState({ value, key }), (e) => mine === turn.current && setState({ error: said(failure(e)), kind: (e as { kind?: string })?.kind, key }));
    };
    const hear = (e: Event) => (e as CustomEvent).detail === id && read();
    read();
    addEventListener("brisa:s3", hear);
    return () => (turn.current++, removeEventListener("brisa:s3", hear));
  }, [key]);
  return state.key === key ? state : { ...state, value: undefined, error: undefined, kind: undefined };
}

/** What may be done there, or why not. */
export const lockOf = (c: Connection) => c.readOnly ? `${c.name} is read only. Its Settings change that.` : "";

/** Which parts show, on this computer. */
export type Panels = { left: boolean; right: boolean; grid: boolean };
const PANELS = "brisa:s3-panels";
export function usePanels() {
  const [panels, setPanels] = useState<Panels>(() => ({ left: true, right: true, grid: false, ...JSON.parse(localStorage.getItem(PANELS) ?? "{}") }));
  const set = (part: Partial<Panels>) => setPanels((now) => {
    const next = { ...now, ...part };
    localStorage.setItem(PANELS, JSON.stringify(next));
    return next;
  });
  return [panels, set] as const;
}

/** The part at the right with the details, as wide as it was dragged. The style is for what holds both. */
export function useSide() {
  const { width, splitter } = useSplit("brisa:s3-side-width", 300, 180, 900, "right");
  return { style: { "--s3-side": `${width}px` } as CSSProperties, splitter };
}
