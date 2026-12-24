/** The project's connections and which are open, shared by the database cards. Nothing here connects by itself. */
import { useEffect, useSyncExternalStore } from "react";
import { dbConnections, dbOpened, dbQueries, type Connection, type Failure, type SavedQuery } from "@brisa/parts/database/api";
import { failure, said } from "@brisa/parts/database/format";

type State = {
  root: string;
  connections?: Connection[];
  open: ReadonlySet<string>;
  /** Why a connection closed, by its id. */
  lost: Readonly<Record<string, string>>;
  /** What a connection has to say. */
  notes: Readonly<Record<string, string>>;
  /** The saved queries of each connection. */
  queries: Readonly<Record<string, SavedQuery[]>>;
  error: string;
};

let state: State = { root: "", open: new Set(), lost: {}, notes: {}, queries: {}, error: "" };
const listeners = new Set<() => void>();

function set(change: Partial<State>) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}

export async function refresh(root: string) {
  try {
    const [connections, open] = await Promise.all([dbConnections(root), dbOpened()]);
    set({ root, connections, open: new Set(open), error: "" });
  } catch (e) {
    set({ root, connections: state.root === root ? state.connections : undefined, error: said(failure(e)) });
  }
}

export async function refreshQueries(id: string) {
  const found = await dbQueries(id);
  set({ queries: { ...state.queries, [id]: found } });
}

export function opened(id: string, note = "") {
  const { [id]: _, ...lost } = state.lost;
  set({ open: new Set([...state.open, id]), lost, notes: { ...state.notes, [id]: note } });
}

export const note = (id: string, text: string) => set({ notes: { ...state.notes, [id]: text } });

export function closed(id: string, why = "") {
  const open = new Set(state.open);
  open.delete(id);
  set({ open, lost: { ...state.lost, [id]: why }, notes: { ...state.notes, [id]: "" } });
}

/** Asks an open connection. If it turns out to be lost, every card of it offers to connect again. */
export async function ask<T>(id: string, answer: Promise<T>): Promise<T> {
  try {
    return await answer;
  } catch (e) {
    const f: Failure = failure(e);
    if (f.kind === "lost") closed(id, f.message);
    throw f;
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useDatabases(root: string) {
  const now = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    if (state.root !== root) void refresh(root);
  }, [root]);
  return now;
}
