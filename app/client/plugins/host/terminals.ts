/** The terminals that are open, for plugins. Each terminal card tells it here. */
import type { Off } from "../api/brisa";

export type Shell = { id: string; root: string; write: (text: string) => void; onOut: (heard: (text: string) => void) => Off; ended: Promise<number> };

const shells = new Map<string, Shell>();
const listeners = new Set<() => void>();
const tell = () => [...listeners].forEach((listener) => listener());

export const terminalsOf = (root: string) => [...shells.values()].filter((it) => it.root === root);
export function onTerminals(listener: () => void): Off {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Adds a terminal. `out` passes on what it writes, and costs nothing while nobody listens. */
export function addShell(id: string, root: string, write: (text: string) => void) {
  const heard = new Set<(text: string) => void>();
  const decoder = new TextDecoder();
  let end: (code: number) => void = () => {};
  const ended = new Promise<number>((done) => (end = done));
  const onOut = (run: (text: string) => void): Off => {
    heard.add(run);
    return () => void heard.delete(run);
  };
  shells.set(id, { id, root, write, onOut, ended });
  tell();
  const out = (data: Uint8Array) => {
    if (!heard.size) return;
    const text = decoder.decode(data, { stream: true });
    heard.forEach((run) => run(text));
  };
  const close = () => {
    shells.delete(id);
    end(0);
    tell();
  };
  return { out, close };
}
