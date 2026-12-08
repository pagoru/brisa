/** Restarting into an installed update, see app/core/src/update.rs. */
import { listen } from "@tauri-apps/api/event";
import { ask, message } from "@tauri-apps/plugin-dialog";
import { useSyncExternalStore } from "react";
import { ptyJobs, updateRestart } from "./backend";
import { flushAll } from "./temp";

/** `folder` is opened again; `temporary` means there are temporary projects to lose. */
type Context = { folder: string | null; temporary: boolean };

/** Long enough to read "Restarting…". */
const NOTICE = 800;
let context: Context = { folder: null, temporary: false };
let restarting = false;
const listeners = new Set<() => void>();

export const setRestartContext = (next: Context) => void (context = next);

const show = (next: boolean) => {
  restarting = next;
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useRestarting = () => useSyncExternalStore(subscribe, () => restarting);

/** What a restart would end for good, as sentences. Empty when it can go ahead without asking. */
export function losses(running: string[], temporary: boolean) {
  return [
    running.length ? `These stop: ${running.join(", ")}.` : "",
    temporary ? "Temporary projects are discarded." : "",
  ].filter(Boolean).join(" ");
}

/** Saves everything, then quits and opens Brisa again. Stays open if something cannot be saved. */
export async function restart() {
  if (restarting) return;
  // The editor in front must not take keys any more.
  (document.activeElement as HTMLElement | null)?.blur();
  show(true);
  try {
    await new Promise((done) => setTimeout(done, NOTICE));
    await flushAll();
    await updateRestart(context.folder);
  } catch (e) {
    show(false);
    await message(String(e), { title: "Brisa did not restart", kind: "error" });
  }
}

/** After Update now: restarts by itself, unless that would end something. */
async function installed() {
  const running = Object.values(await ptyJobs().catch(() => ({})));
  const lost = losses(running, context.temporary);
  const sure = !lost ||
    await ask(`The update is installed. Restart Brisa now? ${lost}`, {
      title: "Restart to update",
      okLabel: "Restart",
      cancelLabel: "Later",
    });
  if (sure) await restart();
}

/** Follows the updates asked for in this window, with Settings open or not. */
export function restartWhenInstalled() {
  const unlisten = listen("update-installed", () => void installed());
  return () => void unlisten.then((off) => off());
}
