/** What each plugin wrote with `brisa.log`, and what went wrong in it. Plugin Tools shows it. */
import { useSyncExternalStore } from "react";

export type Line = { at: number; text: string; kind?: "error" | "in" | "out"; /** The project it ran in. */ root?: string; /** The same line came more times. */ times: number };
const KEPT = 500;

const logs = new Map<string, readonly Line[]>();
const none: readonly Line[] = [];
const listeners = new Set<() => void>();
let waiting = false;
function tell() {
  if (waiting) return;
  waiting = true;
  setTimeout(() => {
    waiting = false;
    listeners.forEach((listener) => listener());
  }, 30);
}

export const logOf = (id: string) => logs.get(id) ?? none;
export const useLog = (id: string) => useSyncExternalStore((listener) => (listeners.add(listener), () => void listeners.delete(listener)), () => logOf(id));

export function write(id: string, text: string, kind?: Line["kind"], root?: string) {
  const lines = logOf(id), last = lines.at(-1);
  const same = last && kind !== "in" && last.text === text && last.kind === kind && last.root === root;
  logs.set(id, same ? [...lines.slice(0, -1), { ...last, at: Date.now(), times: last.times + 1 }] : [...lines, { at: Date.now(), text, kind, root, times: 1 }].slice(-KEPT));
  tell();
}

export function clearLog(id: string) {
  logs.set(id, none);
  tell();
}

/** Any value as a line of the log. */
export function show(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "function") return `ƒ ${value.name}`.trim();
  if (value instanceof Error) return value.message;
  if (value instanceof Uint8Array) return `${value.length} bytes`;
  if (value && typeof value === "object" && "get" in value && "onChange" in value) return `State ${show((value as { get: () => unknown }).get())}`;
  const seen = new Set<unknown>();
  try {
    const text = JSON.stringify(value, (_, it) => {
      if (typeof it === "function") return "ƒ";
      if (typeof it === "bigint") return `${it}n`;
      if (it && typeof it === "object") {
        if (seen.has(it)) return "…";
        seen.add(it);
      }
      return it;
    });
    return text === undefined ? String(value) : text.length > 4000 ? `${text.slice(0, 4000)}…` : text;
  } catch {
    return String(value);
  }
}
