/** Whether a project's Web Preview may read listening ports and render pages: `preview.detect` in brisa.json, on unless false. */
import { useSyncExternalStore } from "react";
import { readFile } from "../backend";
import { read } from "../settings/projectConfig";
import { setting } from "../settings/store";

const state = new Map<string, boolean>();
const tracked = new Map<string, () => void>();
const listeners = new Set<() => void>();

const set = (root: string, value: boolean) => {
  if ((state.get(root) ?? true) === value) return;
  state.set(root, value);
  listeners.forEach((listener) => listener());
};

/** Whether the preview is on, for all projects and for `root`. Unknown until brisa.json is read, which counts as on. */
export const previewEnabled = (root: string) => setting("preview.enabled") && (state.get(root) ?? true);

/** Follows the project's brisa.json until the returned function is called. */
export function trackPreview(root: string) {
  const load = () =>
    void readFile(`${root}/brisa.json`).then((text) => set(root, read(text).preview.detect), () => set(root, true));
  load();
  window.addEventListener("brisa:fs", load);
  const stop = () => window.removeEventListener("brisa:fs", load);
  tracked.get(root)?.();
  tracked.set(root, stop);
  return () => {
    if (tracked.get(root) === stop) tracked.delete(root);
    stop();
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** For a card: re-renders when the project's setting changes. */
export function usePreviewEnabled(root: string) {
  const value = useSyncExternalStore(subscribe, () => previewEnabled(root));
  return value;
}
