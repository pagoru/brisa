/** Calls a command of app/core. The debug logs listen here, as Tauri's own `invoke` cannot be replaced. */
import { invoke as call, type InvokeArgs } from "@tauri-apps/api/core";

type Listener = (command: string, answer: Promise<unknown>) => void;
const listeners = new Set<Listener>();

/** Calls `listener` for every command from now on. */
export const onInvoke = (listener: Listener) => void listeners.add(listener);

export function invoke<T>(command: string, args?: InvokeArgs): Promise<T> {
  const answer = call<T>(command, args);
  listeners.forEach((listener) => listener(command, answer));
  return answer;
}
