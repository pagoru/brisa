/** Whether Git waits for the user to trust a project, shared by the question and the Git cards. */
import { useEffect, useSyncExternalStore } from "react";
import { trustAccept, trustQuestion, type TrustQuestion } from "../backend";
import { changed } from "../git/repo";

/** `later`: answered "Not Now" for this question, so it is only asked when the user opens it. */
type Trust = { question: TrustQuestion | null; later: string };

const NOTHING: Trust = { question: null, later: "" };
const known = new Map<string, Trust>();
const listeners = new Set<() => void>();

const get = (root: string) => known.get(root) ?? NOTHING;

function set(root: string, next: Trust) {
  known.set(root, next);
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useTrust = (root: string) => useSyncExternalStore(subscribe, () => get(root));

/** Looks when the project opens and again when its files or Git's own change, or the window comes back. */
export function useTrustWatch(root: string) {
  useEffect(() => {
    let stale = false;
    const look = () =>
      trustQuestion(root).then((question) => {
        const now = get(root);
        if (stale || (known.has(root) && question?.id === now.question?.id)) return;
        set(root, { ...now, question });
      }, () => {});
    const onFiles = (e: Event) => (e as CustomEvent).detail === root && void look();
    void look();
    window.addEventListener("brisa:fs", onFiles);
    window.addEventListener("focus", look);
    return () => {
      stale = true;
      window.removeEventListener("brisa:fs", onFiles);
      window.removeEventListener("focus", look);
    };
  }, [root]);
}

/** No question is open, or it was answered with trust. */
export const trusted = (root: string) => known.has(root) && !get(root).question;
/** Waits until it is known whether there is a question, which plugins need before they run anything. */
export async function trustLooked(root: string) {
  if (known.has(root)) return;
  // Without Git nothing is asked, as before: the core still looks before each program.
  const question = await trustQuestion(root).catch(() => null);
  if (!known.has(root)) set(root, { ...NOTHING, question });
}
export const onTrust = subscribe;

export const askLater = (root: string) => set(root, { ...get(root), later: get(root).question?.id ?? "" });
export const askNow = (root: string) => set(root, { ...get(root), later: "" });

export async function trust(root: string, id: string) {
  await trustAccept(root, id);
  // Not taken for granted: the settings may have changed while the question was open.
  set(root, { question: await trustQuestion(root), later: "" });
  changed(root);
}
