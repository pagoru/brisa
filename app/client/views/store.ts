/**
 * Saved views. Global ones are `views.<id>` entries of settings.json, so settings sync carries them,
 * each merged on its own. Project ones are in the project's workspace.
 */
import { viewsMigrated, viewsRead } from "../backend";
import { setShared, useSettings } from "../settings/store";
import type { Grid, Layout } from "./layout";

export type View = { id: string; name: string; icon: string; grid: Grid };

/** What a project keeps: its own views, the one shown, and how each other one was left. */
export type ProjectViews = { own: View[]; current: string; states: Record<string, Layout> };

export const useGlobalViews = () => useSettings().views;

export function putGlobal({ id, name, icon, grid }: View) {
  setShared(`views.${id}`, { name, icon, grid });
}

export const dropGlobal = (id: string) => setShared(`views.${id}`, undefined);

/** Moves the views of an older Brisa's views.json into settings.json, once. */
export async function migrateViews() {
  const text = await viewsRead();
  if (!text) return;
  for (const view of JSON.parse(text).views as View[]) putGlobal(view);
  await viewsMigrated();
}
