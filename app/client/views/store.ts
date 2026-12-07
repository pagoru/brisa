/**
 * Saved views, kept on this computer only. Global ones are in `views.json` beside the settings,
 * project ones in the project's workspace. Settings sync carries neither.
 */
import { useEffect, useState } from "react";
import { viewsRead, viewsWrite } from "../backend";
import { takeSharedViews } from "../settings/store";
import type { Grid, Layout } from "./layout";

/** A `pinned` view always shows its saved layout, not the way it was left. */
export type View = { id: string; name: string; icon: string; grid: Grid; pinned?: boolean };

/** What a project keeps: its own views, the one shown, and how each other one was left. */
export type ProjectViews = { own: View[]; current: string; states: Record<string, Layout> };

const CHANGED = "brisa:views";

const read = async (): Promise<View[]> => {
  const text = await viewsRead();
  return text ? JSON.parse(text).views : [];
};

/** Reads again before writing, so a view saved in another window is not lost. */
export async function changeGlobal(change: (views: View[]) => View[]) {
  await viewsWrite(JSON.stringify({ version: 1, views: change(await read()) }, null, 2));
  window.dispatchEvent(new Event(CHANGED));
}

export function useGlobalViews(onError: (e: string) => void) {
  const [views, setViews] = useState<View[]>([]);
  useEffect(() => {
    const load = () => read().then(setViews, (e) => onError(`views.json: ${e}`));
    load();
    window.addEventListener(CHANGED, load);
    window.addEventListener("focus", load);
    return () => {
      window.removeEventListener(CHANGED, load);
      window.removeEventListener("focus", load);
    };
  }, []);
  return views;
}

/** Moves views that an earlier Brisa put in settings.json, where they synced, back to this computer. */
export const migrateViews = () =>
  takeSharedViews((found) =>
    changeGlobal((list) => [...list, ...found.filter((view) => !list.some((v) => v.id === view.id))]),
  );
