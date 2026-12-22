/** What the chat shows, the same for the rail's button and the card. Loaded again whenever the core says that it changed. */
import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import { onSettings, setting } from "../settings/store";
import { chatDo, chatEnable, chatUnlock, chatView, isLocked, why, type Action, type View } from "./api";

export type State = { view?: View; /** Brisa's file for secrets is closed. */ locked: boolean; problem: string; /** The chat on screen, in every project. */ current: string };
let state: State = { locked: false, problem: "", current: "" };
const watchers = new Set<() => void>();
const set = (change: Partial<State>) => {
  state = { ...state, ...change };
  watchers.forEach((watcher) => watcher());
};
const subscribe = (watcher: () => void) => (watchers.add(watcher), () => void watchers.delete(watcher));
export const useChat = () => useSyncExternalStore(subscribe, () => state);
export const showOne = (current: string) => set({ current });

const got = (view: View) => set({ view, locked: false, problem: "" });

let loading: Promise<void> | undefined;
let again = false;
/** One at a time: what changes meanwhile is read right after. */
export function load(): Promise<void> {
  if (loading) return (again = true), loading;
  loading = chatView()
    .then(got, (e) => set(isLocked(e) ? { locked: true } : { problem: why(e) }))
    .finally(() => {
      loading = undefined;
      if (again) return (again = false), load();
    });
  return loading;
}

/** Fails with what to show. */
export async function act(action: Action) {
  try {
    return await chatDo(action);
  } catch (e) {
    throw new Error(why(e));
  } finally {
    await load();
  }
}

export const unlock = () => chatUnlock().then(got, () => {});

/** Follows the setting until the returned function is called. */
export function startChat() {
  let on: boolean | undefined;
  const follow = () => {
    const now = setting("chat.enabled");
    if (now === on) return;
    on = now;
    chatEnable(now).then(() => (now ? load() : set({ view: undefined, locked: false, problem: "" })), console.error);
  };
  follow();
  const stop = onSettings(follow);
  const changed = listen("chat-changed", () => void (on && load()));
  return () => {
    stop();
    void changed.then((off) => off());
  };
}
